// GLSL for the course. World space is the game's own: metres, z up. What a hole
// needs is switched on by #defines put in when its programs are built (SEA,
// DECKS, OASES, WALLED, MOON, REEF, SNOWY; NIGHT, SPACE, DEEP for the sky), so
// an ordinary park pays for none of it.

export const COMMON = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
precision highp int;
uniform sampler2D uNoise;
uniform vec3 uCam, uSun, uSunCol, uSkyTop, uSkyLow, uAmbUp, uAmbDown;
uniform float uTime, uHaze;
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
vec4 nz(vec2 p){return texture(uNoise,p);}
vec3 skyGrad(vec3 d){
#ifdef DEEP
  return mix(uSkyLow,uSkyTop,smoothstep(-.1,.7,d.z))*(1.1+.9*smoothstep(.2,1.,d.z));
#endif
  float h=max(d.z,0.);
  vec3 c=mix(uSkyLow,uSkyTop,1.-exp(-h*10.));
  float s=max(dot(d,uSun),0.);
  c+=uSunCol*(pow(s,8.)*.03+pow(s,60.)*.08);
#if defined(NIGHT)||defined(SPACE)
  return c;
#else
  return c*1.75;
#endif
}
vec3 haze(vec3 c,vec3 p){
  vec3 v=p-uCam; float d=length(v);
  float f=1.-exp(-pow(d*uHaze,1.35));
  vec3 dir=v/d; dir.z=max(dir.z,.02);
  return mix(c,skyGrad(normalize(dir)),clamp(f,0.,.94));
}
vec3 tone(vec3 c){
  c=1.-exp(-c*1.25); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.12);
  return pow(clamp(c,0.,1.),vec3(1./2.2));
}
`;

export const SHADOW = `
uniform sampler2DShadow uSh0; uniform mat4 uShM0; uniform vec2 uTexel; uniform vec4 uBall; uniform float uBallG; uniform int uTaps;
float shadow(vec3 p,vec3 n){
  float s=1.;
  vec3 q=(uShM0*vec4(p+n*.22,1.)).xyz*.5+.5;
  if(all(greaterThan(q,vec3(.003)))&&all(lessThan(q,vec3(.997)))){
    q.z-=.0009; s=0.;
    for(int i=0;i<uTaps;i++){float a=float(i)*2.399+.7; float k=sqrt((float(i)+.5)/float(uTaps))*.42;
      s+=texture(uSh0,vec3(q.xy+vec2(cos(a),sin(a))*k*uTexel,q.z));}
    s/=float(uTaps);
  }
  /* the item in play: sliding under it as it rises, softer the higher it is */
  if(uBall.w>0.){
    float hh=max(uBallG,0.); vec2 c=uBall.xy-uSun.xy/uSun.z*min(hh,.5);
    float r=uBall.w*(1.+min(hh,14.)*.12); float d=length(p.xy-c)/r;
    s*=1.-(.78/(1.+hh*.05))*(1.-smoothstep(.55,1.35,d))*step(p.z,uBall.z+.02);
  }
  return s;
}
#ifdef NIGHT
uniform vec4 uLamp[24]; uniform int uLampN;
vec3 floods(vec3 p,vec3 n){
  vec3 s=vec3(0.);
  for(int i=0;i<uLampN;i++){ vec3 d=uLamp[i].xyz-p; float q=dot(d.xy,d.xy); if(q>4900.) continue; float l=length(d); s+=vec3(1.5,1.38,1.08)*max(dot(n,d/l),0.)*pow(1.-q/4900.,3.)*.62; }
  return min(s,vec3(.85));
}
#endif
#ifdef DEEP
float caustic(vec2 p){ float a=nz(p/9.+uTime*.012).r,b=nz(p/7.-uTime*.015).g; return pow(1.-abs(a-b)*2.2,6.); }
#endif
vec3 lit(vec3 alb,vec3 n,float sh,float ao){
  float nl=dot(n,uSun);
  float w=.3;
  float d=max((nl+w)/(1.+w),0.);
  vec3 amb=mix(uAmbDown,uAmbUp,n.z*.5+.5)*ao;
  return alb*(uSunCol*d*sh+amb);
}
vec3 litAt(vec3 alb,vec3 n,float sh,float ao,vec3 p){
  vec3 c=lit(alb,n,sh,ao);
#ifdef NIGHT
  c+=alb*floods(p,n)*mix(.55,1.,ao);
#endif
#ifdef DEEP
  c+=alb*uSunCol*caustic(p.xy)*max(n.z,0.)*.5*sh;
#endif
  return c;
}
`;

/** What the ground is at a point, per pixel, from the hole's own shapes. */
export const GROUND = `
#define MAXE 16
uniform vec4 uSand[MAXE]; uniform float uSandR[MAXE]; uniform vec4 uSandS[MAXE]; /* shapes: bend, lobes deep, how many, where */ uniform int uSandN;
uniform vec4 uGreen; uniform float uGreenR; uniform vec4 uGreenS;
uniform vec4 uPond[6]; uniform float uPondR[6]; uniform vec4 uPondS[6]; uniform float uPondZ[6]; uniform int uPondN;
uniform vec4 uIsle; uniform float uIsleR; uniform vec4 uIsleS;
uniform vec4 uFw; /* half, wobble, from, length */
uniform vec4 uFwV; /* how much its width varies slowly and quickly, and over what lengths */ uniform vec2 uFwM; /* wander: how far, over what length */ uniform vec3 uSplit; uniform vec2 uGap[3];
uniform float uCorr; uniform vec2 uPin; uniform float uCup; uniform vec2 uTee;
uniform vec3 cFair,cRough,cGreen,cOut,cSand,cFar,cRock;
const vec3 cDeepBank=vec3(.05,.16,.24);
uniform int uLiquid; /* 0 water, 1 lava, 2 crevasse, 3 trench */
uniform vec4 uOasis[6]; uniform float uOasisR[6]; uniform int uOasisN;
uniform highp sampler2D uGnd; uniform vec4 uBox; uniform ivec2 uGn;
/* the ground as sampled: height, along the hole, off its line, and how far past the shore (or a deck's edge) */
vec4 gnd(vec2 p){
  vec2 q=(p-uBox.xy)/uBox.z; vec2 c=clamp(q,vec2(0.),vec2(uGn)-1.001); ivec2 i=ivec2(floor(c)); vec2 f=c-vec2(i);
  return mix(mix(texelFetch(uGnd,i,0),texelFetch(uGnd,i+ivec2(1,0),0),f.x),mix(texelFetch(uGnd,i+ivec2(0,1),0),texelFetch(uGnd,i+ivec2(1,1),0),f.x),f.y);
}
#ifdef RIVER
uniform float uRiverZ; /* how far off its bank is in the ground's last channel */
#endif
float oasis(vec2 p);
/* signed distance to a patch's edge (negative inside), about: an ellipse, bent and lobed by its shape */
float ell(vec4 e,float r,vec4 sh,vec2 p){
  float c=cos(r),s=sin(r); vec2 d=p-e.xy; vec2 q=vec2(d.x*c+d.y*s,-d.x*s+d.y*c);
  float f=1.,st=1.;
  if(sh.z>0.){
    float uu=q.x/e.z; q.y-=sh.x*e.w*(min(2.2,uu*uu)-.4);
    float dv=uu*uu<2.2?2.*sh.x*e.w*uu/e.z:0.; st=1./sqrt(1.+dv*dv);
    vec2 w=q/e.zw; if(dot(w,w)<16.){ float t=atan(w.y,w.x); f=1.+sh.y*(cos(sh.z*t+sh.w)+.35*cos((sh.z+1.)*t+sh.w*2.3)); }
  }
  float k=length(q/e.zw); return st*k*(k-f)/max(length(q/(e.zw*e.zw)),1e-4);
}
float oasis(vec2 p){ float r=9.; for(int i=0;i<uOasisN;i++){ float c=cos(uOasisR[i]),s=sin(uOasisR[i]); vec2 d=p-uOasis[i].xy; r=min(r,length(vec2(d.x*c+d.y*s,-d.x*s+d.y*c)/uOasis[i].zw)); } return r; }
float fwHalf(float s){return uFw.x*(1.+uFwV.x*sin(s/uFwV.z+uFw.y)+uFwV.y*sin(s/uFwV.w+uFw.y*2.));}
/* signed distance to the fairway's edge (negative on it): it can wander, split round an island and break off */
float fwEdge(vec2 sd){
  float s=sd.x,isle=0.;
  float mid=uFwM.x*sin(s/uFwM.y+uFw.y*3.)*smoothstep(20.,90.,s)*smoothstep(15.,85.,uFw.w-s);
  if(s>uSplit.x&&s<uSplit.y) isle=uSplit.z*pow(sin(3.14159*(s-uSplit.x)/(uSplit.y-uSplit.x)),.7);
  float off=abs(sd.y-mid); float d=max(off-fwHalf(s)-isle,max(uFw.z-s,s-uFw.w));
  if(isle>0.) d=max(d,isle-off);
  for(int i=0;i<3;i++) d=max(d,min(s-uGap[i].x,uGap[i].y-s));
  return d;
}
/* how far outside the nearest other stretch of fairway (a capsule each) */
uniform vec4 uTrail[2]; uniform float uTrailR[2]; uniform int uTrailN;
float trail(vec2 p){ float r=1e5; for(int i=0;i<uTrailN;i++){ vec2 a=uTrail[i].xy,b=uTrail[i].zw-a,q=p-a; r=min(r,length(q-b*clamp(dot(q,b)/max(dot(b,b),1e-4),0.,1.))-uTrailR[i]); } return r; }
`;
export const GROUND_COL = `
float edge(float d){float w=max(fwidth(d),.03);return 1.-smoothstep(-w,w,d);}
struct Gr{vec3 c;float sand;float tall;vec3 bump;float fringe;};
Gr ground(vec3 p,vec2 sd,float up){
  Gr g; g.bump=vec3(0.); g.sand=0.; g.tall=1.; g.fringe=0.;
  float D=length(p-uCam);
  vec4 big=nz(p.xy/190.), mid=nz(p.xy/37.+.3), fine=nz(p.xy/6.1), tiny=nz(p.xy/1.3+.5);
  float wob=(mid.r-.5)*1.2;
  float fw=min(fwEdge(sd),trail(p.xy));
  float tee=max(abs(p.x-uTee.x)-4.,abs(p.y-uTee.y-1.)-5.);
  /* rough and what lies past the boundary */
  float out_=smoothstep(uCorr-3.,uCorr+7.,abs(sd.y)+wob*5.);
  out_=max(out_,smoothstep(uFw.w+30.,uFw.w+48.,sd.x+wob*5.));
  vec3 rough=cRough*(.8+.42*mid.r+.3*(big.g-.4));
  rough=mix(rough,cRough*vec3(1.35,1.2,.75),smoothstep(.52,.75,big.r)*.55);
  vec3 outc=cOut*(.86+.3*mid.r)*(.9+.24*big.g);
  vec3 far=cFar*(.62+.72*nz(p.xy/92.).g)*(.75+.5*nz(p.xy/400.).r);
#ifdef SNOWY
  outc=cOut*(.93+.09*mid.r+.06*big.g); far=mix(cFar*(.9+.15*big.g),cRock,smoothstep(.86,.66,up)*.85);
#endif
#ifdef DUNE
  float rip=sin(p.x*.9+p.y*1.7+(mid.g-.5)*14.+(fine.r-.5)*3.); outc*=1.+.035*rip*exp(-D/60.);
#endif
  outc=mix(outc,far,smoothstep(130.,330.,length(p.xy-uCam.xy)-uFw.w*.35));
  g.c=mix(rough,outc,out_);
  g.c*=mix(1.,.72+.56*fine.b,.6*exp(-D/90.));
  /* first cut, fairway with its mowing */
  float cut=edge(fw-1.9);
#ifdef OASES
  float oa=oasis(p.xy)+(mid.r-.5)*.05; float grown=1.-smoothstep(.98,1.03,oa); float shorn=1.-smoothstep(.71,.725,oa);
  vec3 dune=cSand*(.9+.16*mid.r+.08*big.g); float rp=sin(p.x*1.1+p.y*2.3+(mid.g-.5)*16.+(fine.r-.5)*3.); dune*=1.+.05*rp*exp(-D/55.);
  g.c=mix(dune,rough,grown); g.bump.y+=.1*cos(p.x*1.1+p.y*2.3)*0.; g.sand=1.-grown; cut=0.;
#endif
  vec3 fair=cFair;
  float w1=max(fwidth(sd.x)/11.,.015), w2=max(fwidth(sd.y)/9.,.015);
  float a=fract(sd.x/22.), b=fract(sd.y/16.+.25);
  float s1=smoothstep(.5-w1,.5+w1,abs(a-.5)*2.), s2=smoothstep(.5-w2,.5+w2,abs(b-.5)*2.);
  float st=s1*.65+s2*.35;
  fair*=mix(.86,1.12,st)*(.92+.16*mid.r);
  fair*=mix(1.,.86+.28*tiny.b,exp(-D/16.));
  g.c=mix(g.c,mix(cRough,cFair,.5)*(.86+.2*mid.r+.12*fine.b),cut*(1.-out_));
#ifdef OASES
  float fwm=max(shorn,edge(tee));
#else
  float fwm=max(edge(fw),edge(tee));
#endif
#ifdef ICE
  /* polished ice: pale veins and a cold sheen instead of mowing */
  fair=cFair*(.9+.2*mid.r)*(1.+.1*smoothstep(.06,.0,abs(fine.g-.5)))*mix(1.,.93,smoothstep(.03,.0,abs(mid.g-.5)));
#endif
#ifdef MOON
  fair=cFair*mix(.94,1.05,st)*(.92+.16*mid.r);
#endif
 g.c=mix(g.c,fair,fwm);
  g.tall=(1.-cut)*(1.-edge(tee-.6));
#ifdef OASES
  g.tall=grown*(1.-shorn);
#endif
#ifdef MOON
  /* craters: a bright lip round a shaded bowl */
  for(int k=0;k<2;k++){ float cs=k==0?26.:9.; vec2 q=p.xy/cs+float(k)*3.7; vec2 id=floor(q); vec4 h4=texelFetch(uNoise,ivec2(mod(id*37.+11.,256.)),0); if(h4.r<.5) continue; vec2 o2=fract(q)-.5-(h4.gb-.5)*.4; float cr=length(o2)/(.12+.2*h4.a); float keep=1.-fwm; g.bump.xy-=normalize(o2+1e-4)*smoothstep(1.,.6,cr)*smoothstep(.0,.5,cr)*.55*keep; g.bump.xy+=normalize(o2+1e-4)*smoothstep(1.35,1.1,cr)*smoothstep(.95,1.1,cr)*.35*keep; g.c*=1.-.12*smoothstep(1.,.7,cr)*keep; }
  g.tall=0.;
#endif
#if defined(ROCKY)
  /* steep ground past the boundary (and the bluff over the sea) is bare rock, in bands */
  { float steep=smoothstep(.83,.7,up+(fine.r-.5)*.08);
#ifdef SEA
    float e=gnd(p.xy).a; steep*=max(out_,smoothstep(-9.,-6.,e));
#else
    steep*=max(out_,smoothstep(uCorr-3.,uCorr,abs(sd.y)));
#endif
    float bandz=nz(vec2(p.z/23.+mid.r*.07,.3)).r; vec3 rk=cRock*(.62+.8*bandz)*(.82+.36*nz(vec2((p.x+p.y)/7.,p.z/3.)).b);
    g.c=mix(g.c,rk,steep); g.tall*=1.-steep; g.sand=max(g.sand,steep); }
#endif
#ifdef SEA
  { float e=gnd(p.xy).a+(mid.r-.5)*1.5; float bch=smoothstep(-6.5,-5.,e)*smoothstep(.62,.78,up); vec3 bs=cSand*(.88+.2*mid.r)*mix(1.,.62,smoothstep(-1.6,-.2,e)); g.c=mix(g.c,bs,bch); g.tall*=1.-bch; g.sand=max(g.sand,bch); }
#endif
  /* fringe, green */
  float gd=ell(uGreen,uGreenR,uGreenS,p.xy);
  float fr=edge(gd-1.8); g.c=mix(g.c,mix(cFair,cGreen,.45)*(.9+.2*fine.b),fr); g.tall*=1.-fr;
  vec2 gs=p.xy-uGreen.xy; float ck=smoothstep(-.12,.12,sin(gs.x*2.1+gs.y*.9))*.5+smoothstep(-.12,.12,sin(gs.y*2.1-gs.x*.9))*.5;
  g.c=mix(g.c,cGreen*mix(.95,1.06,ck)*(.95+.1*fine.b),edge(gd));
  /* bunkers: a grass lip rolled over a shaded face, raked sand */
  for(int i=0;i<uSandN;i++){
    float e=ell(uSand[i],uSandR[i],uSandS[i],p.xy)+(fine.r-.5)*.5;
    if(e>2.) continue;
    float m=edge(e); vec2 dir=normalize(p.xy-uSand[i].xy);
    vec3 sc=cSand*(.94+.12*mid.r);
    float rake=sin((length((p.xy-uSand[i].xy))+fine.r*.5)*11.);
    sc*=1.+.045*rake*exp(-D/22.);
    sc*=1.-.42*smoothstep(-.9,-.0,e)*smoothstep(-.5,.7,dot(dir,uSun.xy));
    sc*=1.+.1*smoothstep(-1.4,-.2,e)*smoothstep(.2,-.8,dot(dir,uSun.xy));
    g.c=mix(g.c,g.c*1.12,edge(e-.6)*(1.-m));
    g.c=mix(g.c,sc,m); g.sand=max(g.sand,m); g.tall*=1.-edge(e-.5);
    g.bump.xy-=dir*m*smoothstep(-1.8,0.,e)*.55;
  }
  /* wet sandy banks */
  for(int i=0;i<=uPondN;i++){
    float e=9.,hgt=0.;
    if(i<uPondN){ e=ell(uPond[i],uPondR[i],uPondS[i],p.xy); hgt=p.z-uPondZ[i]; }
#ifdef RIVER
    else { e=gnd(p.xy).a; hgt=p.z-uRiverZ; }
#endif
    if(e<6.){
      float bank=1.-smoothstep(.16,.5,hgt+(fine.r-.5)*.3);
      vec3 bc=cSand*mix(.5,.95,smoothstep(.0,.3,hgt))*(.85+.3*fine.b);
      if(uLiquid==1) bc=vec3(.028,.02,.017)*(.7+.8*fine.b)+vec3(1.1,.16,.01)*smoothstep(.35,.0,hgt)*(.4+.6*mid.b);
      if(uLiquid==2) bc=mix(vec3(.35,.68,.9),vec3(1.),smoothstep(.0,.35,hgt));
      if(uLiquid==3) bc=mix(cDeepBank,cSand,smoothstep(.0,.4,hgt));
      g.c=mix(g.c,bc,bank); g.tall*=1.-bank; g.sand=max(g.sand,bank*.6);
    }
  }
  /* the ring that counts as holed, and the cup */
  float pd=length(p.xy-uPin);
  if(pd<1.4){
    float an=atan(p.y-uPin.y,p.x-uPin.x);
    float da=smoothstep(-.1,.1,sin(an*14.));
    float fw2=max(fwidth(pd),.012);
    g.c=mix(g.c,vec3(1.1),(1.-smoothstep(.018,.018+fw2,abs(pd-1.)))*da*.9);
    g.c=mix(g.c,vec3(.9),1.-smoothstep(uCup+.016,uCup+.016+fw2,pd));
    if(fwidth(pd)>=uCup*.4) g.c=mix(g.c,vec3(.01,.02,.01),1.-smoothstep(uCup,uCup+fw2,pd));
  }
  return g;
}
`;

export const TERRAIN_VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec2 aSd;
uniform mat4 uVP; out vec3 vP; out vec3 vN; out vec2 vSd;
void main(){vP=aPos;vN=aNor;vSd=aSd;gl_Position=uVP*vec4(aPos,1.);}`;

export const TERRAIN_FS = `
in vec3 vP; in vec3 vN; in vec2 vSd; out vec4 o; uniform float uClip;
void main(){
  if(vP.z<uClip) discard;
  /* open over the cup, whose inside is drawn below (far off, a dark spot does) */
  { float pd=length(vP.xy-uPin); if(fwidth(pd)<uCup*.4&&pd<uCup) discard; }
  vec3 n=normalize(vN);
  Gr g=ground(vP,vSd,n.z);
  float D=length(vP-uCam);
  float k=exp(-D/45.);
  vec2 e=vec2(.09,0.);
  if(D<70.){
    float a=nz(vP.xy/2.7).b;
    vec2 gr=vec2(nz((vP.xy+e.xy)/2.7).b-a,nz((vP.xy+e.yx)/2.7).b-a);
    n=normalize(n-vec3(gr*.6*mix(.4,1.,g.tall)*k,0.));
  }
  n=normalize(n+g.bump);
  float sh=shadow(vP,normalize(vN));
  float ao=mix(1.,.82,g.tall*exp(-D/60.));
  vec3 c=litAt(g.c,n,sh,ao,vP);
  /* light through and off the grass towards the sun */
  vec3 v=normalize(vP-uCam);
  float back=pow(max(dot(v,uSun),0.),3.);
  c+=g.c*uSunCol*back*sh*(1.-g.sand)*.35;
#ifdef ICE
  { if(fwEdge(vSd)<0.&&ell(uGreen,uGreenR,uGreenS,vP.xy)>1.8){ vec3 h=normalize(uSun-v); c+=uSunCol*pow(max(dot(n,h),0.),140.)*.8*sh; c=mix(c,skyGrad(reflect(v,n)),.12+.4*pow(1.-max(dot(n,-v),0.),4.)); } }
#endif
  o=vec4(tone(haze(c,vP)),1.);
}`;

export const CUP_VS = `#version 300 es
in vec3 aPos; uniform mat4 uVP; out vec3 vP;
void main(){vP=aPos;gl_Position=uVP*vec4(aPos,1.);}`;

/**
 * The inside of the cup, seen through the gap in the green: a patch over the
 * gap follows each line of sight down to the wall, the floor or the stick, and
 * writes that depth, so a ball can drop in and be hidden by the near edge.
 */
export const CUP_FS = `
in vec3 vP; out vec4 o;
uniform mat4 uVP; uniform vec2 uPin; uniform float uCup; uniform vec4 uCupZ; /* height at the pin, slope, how deep */
void main(){
  vec3 d=normalize(vP-uCam); vec2 q=vP.xy-uPin;
  q*=min(1.,uCup*.999/max(length(q),1e-4)); /* (the green is a hair off the patch: start from the edge) */
  float a=max(dot(d.xy,d.xy),1e-6),b=dot(q,d.xy),c=dot(q,q)-uCup*uCup;
  float t=(-b+sqrt(max(b*b-a*c,0.)))/a;
  float tf=d.z<-1e-4?(uCupZ.x-uCupZ.w-vP.z)/d.z:1e6;
  bool onFloor=tf<t; if(onFloor) t=tf;
  vec3 h=vP+d*t; vec2 e=h.xy-uPin;
  vec3 n=onFloor?vec3(0.,0.,1.):vec3(-e/max(length(e),1e-4),0.);
  float down=max(0.,uCupZ.x+dot(uCupZ.yz,e)-h.z);
  /* earth at the top, then the white liner */
  float px=max(fwidth(down),.002);
  vec3 alb=mix(vec3(.16,.09,.045),vec3(.62),smoothstep(.028-px,.028+px,down));
  if(onFloor) alb=vec3(.2);
  float rs=.024,cs=dot(q,q)-rs*rs,ds=b*b-a*cs;
  if(ds>0.){ float ts=(-b-sqrt(ds))/a; if(ts>0.&&ts<t){ t=ts; h=vP+d*t; e=h.xy-uPin; n=vec3(e/rs,0.); down=max(0.,uCupZ.x-h.z); alb=vec3(.85); } }
  /* the sun only reaches as far down as it slants in over the edge */
  vec2 s=e+uSun.xy*down/max(uSun.z,.05);
  float lit=1.-smoothstep(uCup*.94,uCup*1.04,length(s));
  float open=mix(.9,.06,smoothstep(0.,uCupZ.w*.8,down));
  vec3 col=alb*(uSunCol*max(dot(n,uSun),0.)*lit*mix(1.,.45,smoothstep(0.,uCupZ.w,down))+mix(uAmbDown,uAmbUp,.7)*open);
  if(length(vP.xy-uPin)>uCup) h=vP+d*.1; /* outside the gap the green hides it */
  vec4 k=uVP*vec4(h,1.); gl_FragDepth=clamp(k.z/k.w*.5+.5,0.,1.);
  o=vec4(tone(haze(col,h)),1.);
}`;

export const OBJ_VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec4 aCol; in vec2 aUv;
in vec4 iPos; in vec4 iTint; /* xyz scale ; rgb rot */
uniform mat4 uVP; uniform float uTime; uniform float uWind; uniform vec2 uFlagN; uniform vec3 uLean;
out vec3 vP; out vec3 vN; out vec4 vC; out vec2 vUv; out float vH;
void main(){
  float c=cos(iTint.a),s=sin(iTint.a);
  vec3 q=vec3(aPos.x*c-aPos.y*s,aPos.x*s+aPos.y*c,aPos.z)*iPos.w;
#ifdef REEF
  float sw=sin(uTime*1.1+iPos.x*.37+iPos.y*.21+q.z*.7)*q.z*.07;
#else
  float sw=sin(uTime*1.4+iPos.x*.37+iPos.y*.21+q.z*.3)*uWind*q.z*q.z*.004;
#endif
  if(aCol.a>.15&&aCol.a<.22){ float w=(sin(uTime*5.-aUv.x*6.)*.07+sin(uTime*23.-aUv.x*9.)*uLean.z)*aUv.x*iPos.w; q.xy+=vec2(-s,c)*0.+uFlagN*w; q.z-=.12*aUv.x*aUv.x*iPos.w; sw=0.; }
  if(aCol.a<.6) sw=0.;
  /* a flagstick knocked: it bends from the cup up */
  float bend=aPos.z/2.2; q.xy+=uLean.xy*bend*bend*iPos.w;
  vP=iPos.xyz+q+vec3(sw,sw*.4,0.);
  vN=vec3(aNor.x*c-aNor.y*s,aNor.x*s+aNor.y*c,aNor.z);
  vC=vec4(mix(aCol.rgb,aCol.rgb*iTint.rgb,step(.5,aCol.a)),aCol.a); vUv=aUv; vH=aPos.z;
  gl_Position=uVP*vec4(vP,1.);
}`;

/** aCol.a: 0 solid, 0.2 the flag, 0.25 shiny solid, 0.35 glowing, 0.45 a wall with windows, 0.75 foliage (tinted by the plant). */
export const OBJ_FS = `
uniform float uClip; uniform float uLitWin;
in vec3 vP; in vec3 vN; in vec4 vC; in vec2 vUv; in float vH; out vec4 o;
void main(){
  if(vP.z<uClip) discard;
  float alpha=1.; vec3 alb=vC.rgb; float ao=1.;
  vec3 n=normalize(vN); vec3 v=normalize(vP-uCam);
  if(vC.a<.6&&!gl_FrontFacing) n=-n;
  float D=length(vP-uCam);
  if(D<11.&&(vC.a<.1||vC.a>.6)){ float ig=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); if(ig>mix(.12,1.,smoothstep(4.,11.,D))) discard; }
  if(vC.a>.6&&vC.a<.9){
    float q=nz(vec2(vP.x+vP.y,vP.z*1.2)/5.).b*.6+nz(vec2(vP.x-vP.y,vP.z)/1.9).b*.4;
    alb*=mix(1.,.62+.76*q,exp(-D/140.));
    n=normalize(n+vec3(q-.5)*.5);
  }
  if(vC.a>.3&&vC.a<.4){ o=vec4(tone(haze(alb*2.6,vP)),1.); return; }
  float glow=0.; float glass=0.;
  if(vC.a>.4&&vC.a<.5){
    /* storeys 3.6 m high, windows 2.6 m apart; far off they melt into one tone */
    vec2 w=vec2(vUv.x/2.6,vUv.y/3.6); vec2 fw=fwidth(w); vec2 f=abs(fract(w)-.5);
    float far=clamp(max(fw.x,fw.y)*1.6,0.,1.);
    glass=mix(smoothstep(.36+fw.x,.36-fw.x,f.x)*smoothstep(.3+fw.y,.3-fw.y,f.y),.42,far);
    float id=texelFetch(uNoise,ivec2(mod(floor(w)*vec2(17.,31.)+floor(vP.xy/40.)*7.,256.)),0).b;
    glow=glass*step(.62,id)*(1.-far)+far*glass*.35; ao=.75+.25*smoothstep(-34.,0.,vP.z);
  }
  float sh=shadow(vP,n);
  if(vC.a>.6) sh=mix(sh,1.,.12);
  if(glass>0.){ vec3 g2=mix(vec3(.06,.1,.17),skyGrad(reflect(v,n))*.6,.5); alb=mix(alb,g2,glass); }
  vec3 c=litAt(alb,n,sh,ao,vP)+vec3(1.5,1.02,.5)*glow*uLitWin;
  if(vC.a>.6){
    float rim=pow(1.-max(dot(n,-v),0.),3.);
    c+=alb*uSunCol*(pow(max(dot(v,uSun),0.),2.)*.5*sh+rim*.22*max(n.z+.3,0.));
  }
  if(vC.a>.2&&vC.a<.3){ vec3 h=normalize(uSun-v); c+=uSunCol*pow(max(dot(n,h),0.),60.)*.35*sh; }
  o=vec4(tone(haze(c,vP)),alpha);
}`;

export const DEPTH_FS = `#version 300 es
precision highp float; in vec4 vC; out vec4 o; void main(){ o=vec4(1.); }`;

export const GRASS_VS = `
in vec2 aBl; in vec4 iR;
uniform mat4 uVP; uniform float uWind,uTile,uWide,uMown,uBlades,uWild; uniform vec2 uCtr; out vec3 vC;
void main(){
  vC=vec3(0.); gl_Position=vec4(2.,2.,2.,1.);
  vec2 w=iR.xy*uTile; w+=uTile*round((uCtr-w)/uTile);
  vec2 bq=(w-uBox.xy)/uBox.z; if(bq.x<0.||bq.y<0.||bq.x>float(uGn.x-1)||bq.y>float(uGn.y-1)) return;
  vec4 g=gnd(w); vec2 sd=g.yz;
#ifdef SEA
  if(g.a>-7.) return;
#endif
#ifdef DECKS
  if(g.a>-.4) return;
#endif
  float past=max(abs(sd.y)-uCorr,sd.x-uFw.w-34.); if(uWild<.5&&past>-2.+fract(iR.w*9.1)*4.) return;
  float fw=min(fwEdge(sd),trail(w));
  float tee=max(abs(w.x-uTee.x)-4.,abs(w.y-uTee.y-1.)-5.);
  float gd=ell(uGreen,uGreenR,uGreenS,w); if(gd<1.9) return;
  for(int i=0;i<uSandN;i++) if(ell(uSand[i],uSandR[i],uSandS[i],w)<.5) return;
  for(int i=0;i<uPondN;i++) if(ell(uPond[i],uPondR[i],uPondS[i],w)<1.9) return;
#ifdef RIVER
  if(g.a<1.9) return;
#endif
#ifdef OASES
  float oa=oasis(w); if(oa>.99) return; bool mown=oa<.72||tee<.1; bool cut=false;
#else
  bool mown=fw<0.||tee<.1; bool cut=!mown&&fw<1.9;
#endif
  float h=(mown?.024*uMown:cut?.055:.17+.1*iR.w)*uBlades; if(h<.01) return;
  float e=length(w-uCtr)/uTile*2.; h*=1.-smoothstep(.72,1.,e); if(h<.006) return;
  float a=iR.z*6.283,t=aBl.y; vec2 side=vec2(cos(a),sin(a)),fwd=vec2(-side.y,side.x);
  float gu=textureLod(uNoise,w/40.+uTime*.03,0.).r;
  float bend=((iR.w-.3)*.7+uWind*(gu-.35)*1.2)*t*t;
  vec3 p=vec3(w,g.x-.004); p.xy+=side*aBl.x*(mown?.5:1.)*uWide*(1.-t*.85)+fwd*bend*h; p.z+=t*h*(1.-.3*abs(bend));
  vec4 big=textureLod(uNoise,w/190.,0.), mid=textureLod(uNoise,w/37.+.3,0.);
  vec3 b=cRough*(.8+.42*mid.r+.3*(big.g-.4)); b=mix(b,cRough*vec3(1.35,1.2,.75),smoothstep(.52,.75,big.r)*.55);
  if(cut) b=mix(cRough,cFair,.5)*(.92+.2*mid.r); if(mown) b=cFair*(.98+.16*mid.r);
  if(past>0.) b=mix(b,cOut*(.86+.3*mid.r)*(.9+.24*big.g),smoothstep(0.,7.,past));
  float v=fract(iR.w*7.3); b*=mown?mix(.93,1.12,t)*(.95+.1*v):mix(.66,1.3,t)*(.82+.36*v);
  float sh=shadow(vec3(w,g.x),vec3(0,0,1));
  vec3 c=litAt(b,normalize(vec3(fwd*.35+side*aBl.x*.4,1.)),sh,mix(mown?.92:.62,1.,t),p);
  vec3 vv=normalize(p-uCam); c+=b*uSunCol*pow(max(dot(vv,uSun),0.),2.)*.7*t*sh;
  vC=tone(haze(c,p)); gl_Position=uVP*vec4(p,1.);
}`;
export const GRASS_FS = `#version 300 es
precision mediump float; in vec3 vC; out vec4 o; void main(){o=vec4(vC,1.);}`;

/** The item in play. Drawn a little towards the camera, so blades of grass don't swallow it. */
export const ITEM_VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec4 aCol; uniform mat4 uVP; uniform mat3 uRot; uniform vec3 uAt,uCamV; uniform float uSize; uniform float uPull; /* how far in front of the grass it is kept, metres */
out vec3 vP; out vec3 vN; out vec3 vO; out vec4 vC;
void main(){ vO=aPos; vN=uRot*aNor; vP=uAt+uRot*aPos*uSize; vC=aCol; gl_Position=uVP*vec4(vP,1.);
  vec4 n=uVP*vec4(vP+normalize(uCamV-vP)*uPull,1.); gl_Position.z=n.z/n.w*gl_Position.w; }`;
/** uKind: 0 its own colours, 1 golf ball, 2 stitched ball, 3 croquet ball, 4 soccer ball, 5 tennis ball, 6 frisbee, 7 puck, 8 bag, 9 lacrosse ball, 10 paper plane, 11 volleyball, 12 flying ring. */
export const ITEM_FS = `
in vec3 vP; in vec3 vN; in vec3 vO; in vec4 vC; out vec4 o; uniform int uKind; uniform vec4 uTint; /* rgb, and how much of it (0: its own colours) */ uniform float uGhost; /* 1: another player's, pale and seen through */ uniform vec3 uSeam[48]; uniform vec3 uPatch[12];
void main(){
  vec3 n=normalize(vN),v=normalize(vP-uCam); if(dot(n,v)>0.&&uKind==0) n=-n;
  vec3 alb=vC.rgb; vec3 q=normalize(vO);
  if(uKind==1){ vec3 g=fract(q*6.)-.5; float d=dot(g,g); alb*=.86+.14*smoothstep(.05,.16,d); }
  if(uKind==2){ float b=-1.; for(int i=0;i<48;i++) b=max(b,dot(q,uSeam[i])); float w=fwidth(b)+.0004; alb=mix(alb,vec3(.62,.03,.03),smoothstep(.9965-w,.9965+w,b)); }
  if(uKind==3){ float w=fwidth(q.z)+.01; alb=mix(vec3(.9),alb,smoothstep(.13-w,.13+w,abs(q.z))); }
  if(uKind==4){ float b=-1.; for(int i=0;i<12;i++) b=max(b,dot(q,uPatch[i])); float w=fwidth(b)+.002; alb=mix(alb,vec3(.025,.025,.035),smoothstep(.925-w,.925+w,b)); }
  if(uKind==5){ float b=-1.; for(int i=0;i<48;i++) b=max(b,dot(q,uSeam[i])); float w=fwidth(b)+.0006; alb=mix(alb,vec3(.92,.94,.86),smoothstep(.994-w,.994+w,b)); }
  if(uKind==6){
    /* printed so its spin shows: a white star on the lid and a white ring; no marks on the rim */
    float r=length(vO.xy), an=atan(vO.y,vO.x); float w=fwidth(r)+.01;
    float star=.2+.17*cos(an*3.); alb=mix(alb,vec3(.95),smoothstep(star+w,star-w,r-.12)*step(0.,vO.z));
    alb=mix(alb,vec3(.95),smoothstep(w,0.,abs(r-.62)-.015));
  }
  if(uKind==7){ float r=length(vO.xy); float bar=smoothstep(.13,.1,abs(vO.y))*step(r,.78)+smoothstep(.13,.1,abs(vO.x-.3))*step(abs(vO.y),.5)*step(r,.78); alb=mix(alb,vec3(.8,.82,.86),clamp(bar,0.,1.)*step(.2,abs(vO.z))); }
  if(uKind==8){ float d=min(abs(vO.x-vO.y),abs(vO.x+vO.y)); alb=mix(alb,vec3(.93,.9,.84),smoothstep(.1,.07,d)*step(max(abs(vO.x),abs(vO.y)),.55)); }
  if(uKind==9){ float w=fwidth(q.z)+.01; alb=mix(alb,vec3(.95),smoothstep(.09+w,.09-w,abs(q.z))*step(.0,sin(atan(q.y,q.x)*3.))); }
  if(uKind==11){
    /* three bands on each of six faces, each face's running across its neighbours' */
    vec3 a=abs(q); vec2 f; if(a.x>a.y&&a.x>a.z) f=q.yz/a.x; else if(a.y>a.z) f=q.zx/a.y; else f=q.xy/a.z;
    float w=fwidth(f.x)+.02; float b=step(.34,abs(f.x)); vec3 band=mix(vec3(.92,.7,.05),f.x>0.?vec3(.04,.16,.62):vec3(.9),b);
    float seam=min(abs(abs(f.x)-.34),1.-max(abs(f.x),abs(f.y))); alb=mix(vec3(.12,.13,.18),band,smoothstep(.0,.03+min(w,.1),seam));
  }
  if(uKind==12){ float an=atan(vO.y,vO.x); alb=mix(alb,vec3(.95),smoothstep(.86,.92,cos(an*3.))); }
  if(uTint.a>0.) alb=mix(alb,uTint.rgb*(.4+.75*dot(alb,vec3(.3,.59,.11))),uTint.a);
  float ao=mix(.5,1.,smoothstep(-1.,.3,n.z));
  vec3 c=litAt(alb,n,1.,ao,vP)+lin(vec3(.35,.6,.3))*max(-n.z,0.)*.3*alb;
  if(uKind==10) c+=alb*uSunCol*.3; /* paper: the light comes through */
#ifdef NIGHT
  c+=alb*vec3(.35,.6,.4);
#endif
  vec3 h=normalize(uSun-v); c+=uSunCol*pow(max(dot(n,h),0.),46.)*.3;
  o=vec4(tone(haze(c,vP)),1.);
  if(uGhost>0.){ float rim=pow(1.-abs(dot(n,v)),1.4); float g=dot(o.rgb,vec3(.3,.59,.11)); o=vec4(mix(mix(o.rgb,vec3(g),.5),vec3(.65,.95,1.),.45+.4*rim),.5+.45*rim); }
}`;

export const SKY_VS = `#version 300 es
in vec2 aQ; uniform mat4 uInv; out vec3 vD; uniform float uFlip;
void main(){ vec4 a=uInv*vec4(aQ,1.,1.), b=uInv*vec4(aQ,-1.,1.); vD=a.xyz/a.w-b.xyz/b.w; gl_Position=vec4(aQ,.99999,1.); }`;
export const SKY_FS = `
in vec3 vD; out vec4 o; uniform float uCloud,uFloor; uniform vec2 uFwd; uniform int uPuffs; uniform float uEarth;
vec4 snz(vec2 p){ vec2 q=p*256.-.5,i=floor(q),f=fract(q); f=f*f*f*(f*(f*6.-15.)+10.); return nz((i+f+.5)/256.); }
float dens(vec2 p){
  float n=snz(p*.035).r*.6+snz(p*.09+.4).g*.26+snz(p*.23).g*.12+snz(p*.5).b*.07;
  return n;
}
void main(){
  vec3 d=normalize(vD);
#ifdef CLOUDSEA
  if(d.z<-.004){
    /* the tops of the clouds, far below, to the horizon */
    float t=(uFloor-uCam.z)/d.z; vec2 q=(uCam.xy+d.xy*t)/520.+uTime*.0012;
    float a=dens(q*4.), b=dens(q*4.+normalize(uSun.xy)*.5); float l=clamp(.55+(a-b)*3.,0.,1.);
    vec3 cs=mix(uSkyLow*1.05,vec3(1.75,1.68,1.6)*(uSunCol*.45+.5),l*.75+.12); cs=mix(cs,mix(uSkyTop,uSkyLow,.45)*1.2,smoothstep(.5,.3,a)*.7);
    vec3 hz=skyGrad(vec3(normalize(d.xy),.0)); o=vec4(tone(mix(hz,cs,exp(-t/2600.))),1.); return;
  }
#endif
#ifdef DEEP
  { vec3 c0=skyGrad(d); float az=atan(d.y,d.x); float ray=nz(vec2(az*1.3+uTime*.006,.2)).r*nz(vec2(az*3.1-uTime*.01,.7)).g; c0+=uSunCol*pow(ray,2.)*smoothstep(-.05,.6,d.z)*1.1; o=vec4(tone(c0),1.); return; }
#endif
  if(d.z<0.) d.z=0.; vec3 c=skyGrad(d);
#if defined(NIGHT)||defined(SPACE)
  { vec3 a3=abs(d); vec2 uv=a3.z>max(a3.x,a3.y)?d.xy/a3.z:a3.x>a3.y?vec2(d.y/a3.x+3.,d.z/a3.x):vec2(d.x/a3.y+6.,d.z/a3.y);
    vec2 g2=uv*70.; vec3 q3=fract(vec3(floor(g2).xyx)*vec3(.1031,.103,.0973)+.13); q3+=dot(q3,q3.yxz+33.33); vec4 r4=vec4(fract((q3.xxy+q3.yzz)*q3.zyx),1.); vec2 off=fract(g2)-.5-(r4.gb-.5)*.6;
    float st=step(.86,r4.r)*smoothstep(.11,.0,length(off))*(.35+1.6*fract(r4.b*17.)); st*=.75+.25*sin(uTime*2.+r4.g*40.);
    c+=vec3(.85,.92,1.1)*st*smoothstep(.0,.12,d.z); }
  float se=dot(d,uSun);
#ifdef NIGHT
  { vec3 md=normalize(vec3(uFwd*cos(.17)+vec2(-uFwd.y,uFwd.x)*sin(.17),.24)); float q=dot(d,md); vec3 t1=normalize(cross(md,vec3(0,0,1))); vec2 mp=vec2(dot(d,t1),dot(d,cross(t1,md)))/.042; float r=length(mp);
    c+=vec3(.35,.42,.6)*exp(-max(r-1.,0.)*1.1)*.35*step(0.,q); if(q>0.&&r<1.15){ float full=smoothstep(1.03,.97,r); float cut=smoothstep(.86,.94,length(mp-vec2(.5,.22))); float mm=.85+.3*nz(mp*.12+.3).r; c=mix(c,vec3(1.5,1.55,1.6)*mm,full*cut); } }
#else
  c+=vec3(3.)*smoothstep(.9994,.9997,se)+uSunCol*pow(max(se,0.),700.)*.7;
  { float az=uEarth; vec3 md=normalize(vec3(uFwd*cos(az)+vec2(-uFwd.y,uFwd.x)*sin(az),.23)); vec3 t1=normalize(cross(md,vec3(0,0,1))); vec3 t2=cross(t1,md); vec2 mp=vec2(dot(d,t1),dot(d,t2))/.062; float r=length(mp);
    if(dot(d,md)>0.&&r<1.35){ float z=sqrt(max(0.,1.-r*r)); vec3 n3=vec3(mp,z); vec2 uv2=vec2(atan(n3.x,n3.z)*.16+uTime*.0006,n3.y*.22); float land=smoothstep(.5,.56,snz(uv2+.31).r*.7+snz(uv2*2.7).g*.3); float cl=smoothstep(.5,.72,snz(uv2*vec2(1.6,3.)+.7).g);
      vec3 e=mix(vec3(.02,.13,.5),mix(vec3(.08,.3,.08),vec3(.4,.3,.13),smoothstep(.3,.7,snz(uv2*3.).r)),land); e=mix(e,vec3(1.1),max(cl,smoothstep(.8,.93,abs(n3.y)))); vec3 sl=vec3(dot(uSun,t1),dot(uSun,t2),-dot(uSun,md)); float li=clamp(dot(n3,normalize(sl+vec3(0.,0.,.75)))*1.3+.1,.02,1.);
      c=mix(c,e*li*1.7,smoothstep(1.01,.985,r)); c+=vec3(.2,.5,1.1)*exp(-abs(r-1.)*9.)*.6*li; } }
#endif
  o=vec4(tone(c),1.); return;
#else
  float s=max(dot(d,uSun),0.);
  c+=uSunCol*smoothstep(.9991,.9995,s)*3.*step(uCloud,.3);
  float h=max(d.z,.0);
  vec2 p=d.xy/(h+.16)*2.1+uTime*.004;
  float th=mix(.66,.44,uCloud);
  if(uPuffs>0){
    /* rounded cumulus: soft balls, lit from the sun's side, flat underneath */
    vec2 a2=vec2(atan(dot(d.xy,vec2(-uFwd.y,uFwd.x)),dot(d.xy,uFwd)),d.z);
    for(int k=0;k<uPuffs;k++){
      float fk=float(k); vec2 cc=vec2(fract(fk*.618+.12+uTime*.0006)*.8-.4,.07+.17*fract(fk*.37+.55)); float sc=.012+.042*cc.y/.24;
      if(abs(a2.x-cc.x)>sc*3.2||abs(a2.y-cc.y)>sc*2.) continue;
      float best=-1.; vec3 nn=vec3(0.); float cov=0.;
      for(int j=0;j<9;j++){ float fj=float(j); float ux=(fj/4.-1.)*.9+(fract(sin(fk*3.1+fj*12.9)*91.7)-.5)*.35; float h1=fract(sin(fk*17.3+fj*7.1)*437.5);
        float r=sc*(.34+.62*(1.-ux*ux))*(.7+.5*h1); vec2 o2=cc+vec2(ux*sc*1.9,r*.55+(1.-ux*ux)*sc*.45*h1);
        vec2 e=(a2-o2)/r; e.y*=1.08; float q=1.-dot(e,e); cov=max(cov,smoothstep(0.,.09,q)); if(q>0.&&q*r*r>best){best=q*r*r; nn=vec3(e,sqrt(q));} }
      cov*=smoothstep(-.12,.1,(a2.y-cc.y)/sc);
      float l=clamp(dot(normalize(nn),normalize(vec3(-.55,.75,.35)))*.5+.55,0.,1.); l*=.72+.28*smoothstep(-.1,1.1,(a2.y-cc.y)/sc);
      vec3 cl=mix(mix(uSkyTop,uSkyLow,.62)*1.55,(vec3(.55)+uSunCol*1.15)*vec3(1.,1.02,1.12),l);
      c=mix(c,mix(cl,uSkyLow*1.75,.35*exp(-h*8.)),cov);
    }
    o=vec4(tone(c),1.); return;
  }
  float a=dens(p); float soft=.075;
  float m=smoothstep(th,th+soft,a);
  if(m>0.){
    float t2=dens(p+normalize(uSun.xy+1e-4)*.55);
    float l=clamp(.5+(a-t2)*3.6,0.,1.);
    vec3 cl=mix(mix(uSkyTop,uSkyLow,.55)*1.3,uSunCol*.3+uSkyLow*1.4,l);
    cl=mix(cl,uSkyLow,exp(-h*9.)*.6);
    c=mix(c,cl,m*smoothstep(.015,.11,h)*.96);
  }
  o=vec4(tone(c),1.);
#endif
}`;

export const WATER_FS = `
uniform sampler2D uRefl; uniform vec2 uRes; uniform vec3 cWater,cDeep; uniform float uHasRefl; uniform int uSea;
in vec3 vP; in vec3 vN; in vec2 vSd; out vec4 o;
void main(){
  vec3 v=vP-uCam; float D=length(v); v/=D;
  float shoreD=-1e3;
  for(int i=0;i<uPondN;i++) shoreD=max(shoreD,-ell(uPond[i],uPondR[i],uPondS[i],vP.xy));
#ifdef RIVER
  shoreD=max(shoreD,-gnd(vP.xy).a);
#endif
  if(uIsle.z>0.) shoreD=min(shoreD,ell(uIsle,uIsleR,uIsleS,vP.xy));
#ifdef SEA
  if(uSea==1){ vec2 lo=uBox.xy,hi=uBox.xy+vec2(uGn-1)*uBox.z; shoreD=gnd(vP.xy).a+length(vP.xy-clamp(vP.xy,lo,hi))*uBox.w; }
#endif
  if(uLiquid==1){
    /* lava: a dark crust drifting over the glow */
    vec2 q=vP.xy; float a1=nz(q/23.+uTime*.004).r, a2=nz(q/9.-uTime*.007).g, a3=nz(q/3.7).b; float cr=abs(a1-a2);
    float hot=smoothstep(.16,.0,cr)+smoothstep(1.6,.0,shoreD)*.7; hot*=.75+.25*sin(uTime*1.7+a1*9.);
    vec3 k=vec3(.035,.018,.014)*(.6+.9*a3); vec3 c1=mix(k*2.,mix(vec3(1.3,.13,.01),vec3(2.6,1.15,.2),smoothstep(.55,1.2,hot)),smoothstep(.05,.7,hot));
    o=vec4(tone(haze(c1,vP)),1.); return;
  }
  if(uLiquid>=2){
    /* a crack in the ice, or a trench: down and down into the dark */
    float dp=smoothstep(0.,uLiquid==2?5.:7.,shoreD+(nz(vP.xy/5.).r-.5)*1.6); vec3 top_=uLiquid==2?vec3(.42,.8,1.05):cWater;
    vec3 c2=mix(top_,cDeep,smoothstep(0.,.55,dp)); c2=mix(c2,cDeep*.12,smoothstep(.45,1.,dp)); c2*=.85+.3*nz(vec2(shoreD/3.,(vP.x+vP.y)/13.)).b;
    c2*=uSunCol*.5+uAmbUp; o=vec4(tone(haze(c2,vP)),1.); return;
  }
  float t=uTime*.03;
  vec4 a=nz(vP.xy/41.+vec2(t,t*.6)*.3), b=nz(vP.xy/17.-vec2(t*1.3,-t)*.3), c0=nz(vP.xy/31.+t*.3);
  float amp=.04*exp(-D/170.);
  vec2 sl=(vec2(a.r+b.r,a.g+b.g)-vec2(.98,.98))*amp;
  vec3 n=normalize(vec3(sl,1.));
  float fr=.03+.97*pow(1.-max(dot(n,-v),0.),5.); fr=clamp(fr,0.,.5);
  vec2 uv=gl_FragCoord.xy/uRes+vec2(sl.x*.5,sl.y*1.1);
  vec3 re=uHasRefl>.5?pow(texture(uRefl,clamp(uv,.002,.998)).rgb,vec3(2.2))*1.35:skyGrad(reflect(v,n));
  float dep=smoothstep(0.,uSea==1?34.:7.5,shoreD);
  vec3 body=mix(cWater,cDeep,dep)*(.8+.4*c0.r);
  float sh=mix(.55,1.,shadow(vP,vec3(0,0,1)));
  body*=sh*(uSunCol*.62*uSun.z+uAmbUp*.8);
#ifdef NIGHT
  body+=mix(cWater,cDeep,dep)*floods(vP,vec3(0.,0.,1.))*.5;
#endif
  vec3 c=mix(body,re,fr);
  vec3 h=normalize(uSun-v); float sp=pow(max(dot(n,h),0.),380.);
  c+=uSunCol*sp*1.6*sh;
  /* foam lapping at the bank */
  float w=shoreD+(a.r-.5)*.9+sin(uTime*.9+a.g*6.)*.12;
#ifdef SEA
  /* surf running up the beach in sets */
  if(uSea==1){ float ph=fract(shoreD/7.+uTime*.11+(a.r-.5)*.5+nz(vP.xy/60.).g); float br=smoothstep(.0,.07,ph)*smoothstep(.34,.07,ph)*smoothstep(17.,3.,shoreD)*smoothstep(-.2,.8,shoreD); c=mix(c,vec3(.95)*(uSunCol*.3+uAmbUp*.7)*sh,br*(.35+.6*smoothstep(.42,.6,b.g))); w=shoreD+sin(uTime*.7+nz(vP.xy/30.).r*9.)*.8+(a.r-.5)*1.2; }
#endif
  float foam=(1.-smoothstep(.12,.32,w));
  foam=max(foam,(1.-smoothstep(.0,.09,abs(w-1.05)))*.6*smoothstep(.42,.6,b.g+.1)), foam=max(foam,(1.-smoothstep(.0,.07,abs(w-2.1)))*.3*smoothstep(.5,.6,a.g));
  c=mix(c,vec3(.95)*(uSunCol*.3+uAmbUp*.7)*sh,foam*.85);
  o=vec4(tone(haze(c,vP)),1.);
}`;
