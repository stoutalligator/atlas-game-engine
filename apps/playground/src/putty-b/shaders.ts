// GLSL for style B. World space is the game's own: metres, z up.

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
  float h=max(d.z,0.);
  vec3 c=mix(uSkyLow,uSkyTop,1.-exp(-h*(false?8.5:10.)));
  float s=max(dot(d,uSun),0.);
  c+=uSunCol*(pow(s,8.)*.03+pow(s,60.)*.08);
  return c*(false?1.25:1.75);
}
vec3 haze(vec3 c,vec3 p){
  vec3 v=p-uCam; float d=length(v);
  float f=1.-exp(-pow(d*uHaze,1.35));
  vec3 dir=v/d; dir.z=max(dir.z,.02);
  return mix(c,skyGrad(normalize(dir)),clamp(f,0.,.94));
}
vec3 tone(vec3 c){
  if(false){ c*=.92; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); }
  else { c=1.-exp(-c*1.25); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.12); }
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
vec3 lit(vec3 alb,vec3 n,float sh,float ao){
  float nl=dot(n,uSun);
  float w=false?.08:.3;
  float d=max((nl+w)/(1.+w),0.);
  vec3 amb=mix(uAmbDown,uAmbUp,n.z*.5+.5)*ao;
  return alb*(uSunCol*d*mix(.0,1.,sh)+amb);
}
`;

/** What the ground is at a point, per pixel, from the hole's own shapes. */
export const GROUND = `
#define MAXE 16
uniform vec4 uSand[MAXE]; uniform float uSandR[MAXE]; uniform int uSandN;
uniform vec4 uGreen; uniform float uGreenR;
uniform vec4 uPond[4]; uniform float uPondR[4]; uniform float uPondZ[4]; uniform int uPondN;
uniform vec4 uIsle; uniform float uIsleR;
uniform vec4 uFw; /* half, wobble, from, length */
uniform float uCorr; uniform vec2 uPin; uniform vec2 uTee;
uniform vec3 cFair,cRough,cGreen,cOut,cSand,cFar;
/* signed distance to an ellipse's edge (negative inside), about */
float ell(vec4 e,float r,vec2 p){
  float c=cos(r),s=sin(r); vec2 d=p-e.xy; vec2 q=vec2(d.x*c+d.y*s,-d.x*s+d.y*c);
  float k=length(q/e.zw); return k*(k-1.)/max(length(q/(e.zw*e.zw)),1e-4);
}
float fwHalf(float s){return uFw.x*(1.+.14*sin(s/31.+uFw.y)+.06*sin(s/13.+uFw.y*2.));}
`;
export const GROUND_COL = `
float edge(float d){float w=max(fwidth(d),.03);return 1.-smoothstep(-w,w,d);}
struct Gr{vec3 c;float sand;float tall;vec3 bump;float fringe;};
Gr ground(vec3 p,vec2 sd){
  Gr g; g.bump=vec3(0.); g.sand=0.; g.tall=1.; g.fringe=0.;
  float D=length(p-uCam);
  vec4 big=nz(p.xy/190.), mid=nz(p.xy/37.+.3), fine=nz(p.xy/6.1), tiny=nz(p.xy/1.3+.5);
  float wob=(mid.r-.5)*1.2;
  float fw=abs(sd.y)-fwHalf(sd.x);
  fw=max(fw,max(uFw.z-sd.x,sd.x-uFw.w));
  float tee=max(abs(p.x-uTee.x)-4.,abs(p.y-uTee.y-1.)-5.);
  /* rough and what lies past the boundary */
  float out_=smoothstep(uCorr-3.,uCorr+7.,abs(sd.y)+wob*5.);
  out_=max(out_,smoothstep(uFw.w+30.,uFw.w+48.,sd.x+wob*5.));
  vec3 rough=cRough*(.8+.42*mid.r+.3*(big.g-.4));
  rough=mix(rough,cRough*vec3(1.35,1.2,.75),smoothstep(.52,.75,big.r)*.55);
  vec3 outc=cOut*(.86+.3*mid.r)*(.9+.24*big.g);
  vec3 far=cFar*(.62+.72*nz(p.xy/92.).g)*(.75+.5*nz(p.xy/400.).r);
  outc=mix(outc,far,smoothstep(130.,330.,length(p.xy-uCam.xy)-uFw.w*.35));
  g.c=mix(rough,outc,out_);
  g.c*=mix(1.,.72+.56*fine.b,.6*exp(-D/90.));
  if(false) g.c*=.72+.56*mix(.5,tiny.b,exp(-D/30.));
  /* first cut, fairway with its mowing */
  float cut=edge(fw-1.9);
  vec3 fair=cFair;
  float w1=max(fwidth(sd.x)/11.,.015), w2=max(fwidth(sd.y)/9.,.015);
  float a=fract(sd.x/22.), b=fract(sd.y/16.+.25);
  float s1=smoothstep(.5-w1,.5+w1,abs(a-.5)*2.), s2=smoothstep(.5-w2,.5+w2,abs(b-.5)*2.);
  float st=(false? s2*.7+s1*.3 : s1*.65+s2*.35);
  fair*=mix(.86,1.12,st)*(.92+.16*mid.r);
  fair*=mix(1.,.86+.28*tiny.b,exp(-D/16.));
  if(false) fair*=.84+.32*fine.b;
  g.c=mix(g.c,mix(cRough,cFair,.5)*(.86+.2*mid.r+.12*fine.b),cut*(1.-out_));
  float fwm=max(edge(fw),edge(tee)); g.c=mix(g.c,fair,fwm);
  g.tall=(1.-cut)*(1.-edge(tee-.6));
  /* fringe, green */
  float gd=ell(uGreen,uGreenR,p.xy);
  float fr=edge(gd-1.8); g.c=mix(g.c,mix(cFair,cGreen,.45)*(.9+.2*fine.b),fr); g.tall*=1.-fr;
  vec2 gs=p.xy-uGreen.xy; float ck=smoothstep(-.12,.12,sin(gs.x*2.1+gs.y*.9))*.5+smoothstep(-.12,.12,sin(gs.y*2.1-gs.x*.9))*.5;
  g.c=mix(g.c,cGreen*mix(.95,1.06,ck)*(.95+.1*fine.b),edge(gd));
  /* bunkers: a grass lip rolled over a shaded face, raked sand */
  for(int i=0;i<uSandN;i++){
    float e=ell(uSand[i],uSandR[i],p.xy)+(fine.r-.5)*.5;
    if(e>2.) continue;
    float m=edge(e); vec2 dir=normalize(p.xy-uSand[i].xy);
    vec3 sc=cSand*(.94+.12*mid.r);
    float rake=sin((length((p.xy-uSand[i].xy))+fine.r*.5)*11.);
    sc*=1.+.045*rake*exp(-D/22.);
    if(false) sc*=.88+.24*tiny.b;
    sc*=1.-.42*smoothstep(-.9,-.0,e)*smoothstep(-.5,.7,dot(dir,uSun.xy));
    sc*=1.+.1*smoothstep(-1.4,-.2,e)*smoothstep(.2,-.8,dot(dir,uSun.xy));
    g.c=mix(g.c,g.c*1.12,edge(e-.6)*(1.-m));
    g.c=mix(g.c,sc,m); g.sand=max(g.sand,m); g.tall*=1.-edge(e-.5);
    g.bump.xy-=dir*m*smoothstep(-1.8,0.,e)*.55;
  }
  /* wet sandy banks */
  for(int i=0;i<uPondN;i++){
    float e=ell(uPond[i],uPondR[i],p.xy);
    float hgt=p.z-uPondZ[i];
    if(e<6.){
      float bank=1.-smoothstep(.16,.5,hgt+(fine.r-.5)*.3);
      vec3 bc=cSand*mix(.5,.95,smoothstep(.0,.3,hgt))*(.85+.3*fine.b);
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
    g.c=mix(g.c,vec3(.9),1.-smoothstep(.075,.075+fw2,pd));
    g.c=mix(g.c,vec3(.01,.02,.01),1.-smoothstep(.058,.058+fw2,pd));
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
  Gr g=ground(vP,vSd);
  float D=length(vP-uCam);
  vec3 n=normalize(vN);
  float k=exp(-D/45.);
  vec2 e=vec2(.09,0.);
  if(D<70.){
    float a=nz(vP.xy/2.7).b;
    vec2 gr=vec2(nz((vP.xy+e.xy)/2.7).b-a,nz((vP.xy+e.yx)/2.7).b-a);
    n=normalize(n-vec3(gr*(false?1.1:.6)*mix(.4,1.,g.tall)*k,0.));
  }
  n=normalize(n+g.bump);
  float sh=shadow(vP,normalize(vN));
  float ao=mix(1.,.82,g.tall*exp(-D/60.));
  vec3 c=lit(g.c,n,sh,ao);
  /* light through and off the grass towards the sun */
  vec3 v=normalize(vP-uCam);
  float back=pow(max(dot(v,uSun),0.),3.);
  c+=g.c*uSunCol*back*sh*(1.-g.sand)*(false?.25:.35);
  o=vec4(tone(haze(c,vP)),1.);
}`;

export const OBJ_VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec4 aCol; in vec2 aUv;
in vec4 iPos; in vec4 iTint; /* xyz scale ; rgb rot */
uniform mat4 uVP; uniform float uTime; uniform float uWind; uniform vec2 uFlagN;
out vec3 vP; out vec3 vN; out vec4 vC; out vec2 vUv; out float vH;
void main(){
  float c=cos(iTint.a),s=sin(iTint.a);
  vec3 q=vec3(aPos.x*c-aPos.y*s,aPos.x*s+aPos.y*c,aPos.z)*iPos.w;
  float sw=sin(uTime*1.4+iPos.x*.37+iPos.y*.21+q.z*.3)*uWind*q.z*q.z*.004;
  if(aCol.a>.15&&aCol.a<.22){ float w=sin(uTime*5.-aUv.x*6.)*.07*aUv.x*iPos.w; q.xy+=vec2(-s,c)*0.+uFlagN*w; q.z-=.12*aUv.x*aUv.x*iPos.w; sw=0.; }
  if(aCol.a<.6) sw=0.;
  vP=iPos.xyz+q+vec3(sw,sw*.4,0.);
  vN=vec3(aNor.x*c-aNor.y*s,aNor.x*s+aNor.y*c,aNor.z);
  vC=vec4(mix(aCol.rgb,aCol.rgb*iTint.rgb,step(.5,aCol.a)),aCol.a); vUv=aUv; vH=aPos.z;
  gl_Position=uVP*vec4(vP,1.);
}`;

/** aCol.a: 0 solid, 0.25 shiny solid, 0.75 foliage (tinted), 1 leaf card (tinted, cut out). */
export const OBJ_FS = `
uniform sampler2D uLeaf; uniform float uClip;
in vec3 vP; in vec3 vN; in vec4 vC; in vec2 vUv; in float vH; out vec4 o;
void main(){
  if(vP.z<uClip) discard;
  float alpha=1.; vec3 alb=vC.rgb; float ao=1.;
  if(vC.a>.9){ vec4 t=texture(uLeaf,vUv); alpha=t.a; if(alpha<.3) discard; alpha=smoothstep(.3,.6,alpha); alb*=.55+.9*t.g; }
  vec3 n=normalize(vN); vec3 v=normalize(vP-uCam);
  if(vC.a<.6&&!gl_FrontFacing) n=-n;
  float D=length(vP-uCam);
  if(D<11.&&(vC.a<.1||vC.a>.6)){ float ig=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); if(ig>mix(.12,1.,smoothstep(4.,11.,D))) discard; }
  if(vC.a>.6&&vC.a<.9){
    float q=nz(vec2(vP.x+vP.y,vP.z*1.2)/5.).b*.6+nz(vec2(vP.x-vP.y,vP.z)/1.9).b*.4;
    alb*=mix(1.,.62+.76*q,exp(-D/140.));
    n=normalize(n+vec3(q-.5)*.5);
  }
  float sh=shadow(vP,n);
  if(vC.a>.6) sh=mix(sh,1.,.12);
  vec3 c=lit(alb,n,sh,ao);
  if(vC.a>.6){
    float rim=pow(1.-max(dot(n,-v),0.),3.);
    c+=alb*uSunCol*(pow(max(dot(v,uSun),0.),2.)*.5*sh+(false?.0:rim*.22*max(n.z+.3,0.)));
  }
  if(vC.a>.2&&vC.a<.3){ vec3 h=normalize(uSun-v); c+=uSunCol*pow(max(dot(n,h),0.),60.)*.35*sh; }
  o=vec4(tone(haze(c,vP)),alpha);
}`;

export const DEPTH_FS = `#version 300 es
precision highp float; uniform sampler2D uLeaf; in vec4 vC; in vec2 vUv; out vec4 o;
void main(){ if(vC.a>.9&&texture(uLeaf,vUv).a<.4) discard; o=vec4(1.); }`;
export const DEPTH_T_FS = `#version 300 es
precision highp float; out vec4 o; void main(){o=vec4(1.);}`;

export const GRASS_VS = `
in vec2 aBl; in vec4 iR;
uniform highp sampler2D uGnd; uniform vec4 uBox; /* x0 y0 cell */ uniform ivec2 uGn;
uniform mat4 uVP; uniform float uWind,uTile,uWide,uMown; uniform vec2 uCtr; out vec3 vC;
vec4 gnd(vec2 p){
  vec2 q=(p-uBox.xy)/uBox.z; ivec2 i=clamp(ivec2(floor(q)),ivec2(0),uGn-2); vec2 f=clamp(q-vec2(i),0.,1.);
  return mix(mix(texelFetch(uGnd,i,0),texelFetch(uGnd,i+ivec2(1,0),0),f.x),mix(texelFetch(uGnd,i+ivec2(0,1),0),texelFetch(uGnd,i+ivec2(1,1),0),f.x),f.y);
}
void main(){
  vC=vec3(0.); gl_Position=vec4(2.,2.,2.,1.);
  vec2 w=iR.xy*uTile; w+=uTile*round((uCtr-w)/uTile);
  vec4 g=gnd(w); vec2 sd=g.yz;
  float fw=abs(sd.y)-fwHalf(sd.x); fw=max(fw,max(uFw.z-sd.x,sd.x-uFw.w));
  float tee=max(abs(w.x-uTee.x)-4.,abs(w.y-uTee.y-1.)-5.);
  float gd=ell(uGreen,uGreenR,w); if(gd<1.9) return;
  for(int i=0;i<uSandN;i++) if(ell(uSand[i],uSandR[i],w)<.5) return;
  for(int i=0;i<uPondN;i++) if(ell(uPond[i],uPondR[i],w)<1.9) return;
  bool mown=fw<0.||tee<.1; bool cut=!mown&&fw<1.9;
  float h=mown?.024*uMown:cut?.055:.17+.1*iR.w; if(h<.01) return;
  float e=length(w-uCtr)/uTile*2.; h*=1.-smoothstep(.72,1.,e); if(h<.006) return;
  float a=iR.z*6.283,t=aBl.y; vec2 side=vec2(cos(a),sin(a)),fwd=vec2(-side.y,side.x);
  float gu=textureLod(uNoise,w/40.+uTime*.03,0.).r;
  float bend=((iR.w-.3)*.7+uWind*(gu-.35)*1.2)*t*t;
  vec3 p=vec3(w,g.x-.004); p.xy+=side*aBl.x*(mown?.5:1.)*uWide*(1.-t*.85)+fwd*bend*h; p.z+=t*h*(1.-.3*abs(bend));
  vec4 big=textureLod(uNoise,w/190.,0.), mid=textureLod(uNoise,w/37.+.3,0.);
  vec3 b=cRough*(.8+.42*mid.r+.3*(big.g-.4)); b=mix(b,cRough*vec3(1.35,1.2,.75),smoothstep(.52,.75,big.r)*.55);
  if(cut) b=mix(cRough,cFair,.5)*(.92+.2*mid.r); if(mown) b=cFair*(.98+.16*mid.r);
  float v=fract(iR.w*7.3); b*=mown?mix(.93,1.12,t)*(.95+.1*v):mix(.66,1.3,t)*(.82+.36*v);
  float sh=shadow(vec3(w,g.x),vec3(0,0,1));
  vec3 c=lit(b,normalize(vec3(fwd*.35+side*aBl.x*.4,1.)),sh,mix(mown?.92:.62,1.,t));
  vec3 vv=normalize(p-uCam); c+=b*uSunCol*pow(max(dot(vv,uSun),0.),2.)*.7*t*sh;
  vC=tone(haze(c,p)); gl_Position=uVP*vec4(p,1.);
}`;
export const GRASS_FS = `#version 300 es
precision mediump float; in vec3 vC; out vec4 o; void main(){o=vec4(vC,1.);}`;

/** The item in play. Drawn a little towards the camera, so blades of grass don't swallow it. */
export const ITEM_VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec4 aCol; uniform mat4 uVP; uniform mat3 uRot; uniform vec3 uAt,uCamV; uniform float uSize;
out vec3 vP; out vec3 vN; out vec3 vO; out vec4 vC;
void main(){ vO=aPos; vN=uRot*aNor; vP=uAt+uRot*aPos*uSize; vC=aCol; gl_Position=uVP*vec4(vP,1.);
  vec4 n=uVP*vec4(vP+normalize(uCamV-vP)*.4,1.); gl_Position.z=n.z/n.w*gl_Position.w; }`;
/** uKind: 0 its own colours, 1 golf ball, 2 stitched ball, 3 ball with a band. */
export const ITEM_FS = `
in vec3 vP; in vec3 vN; in vec3 vO; in vec4 vC; out vec4 o; uniform int uKind; uniform vec3 uSeam[48];
void main(){
  vec3 n=normalize(vN),v=normalize(vP-uCam); if(dot(n,v)>0.&&uKind==0) n=-n;
  vec3 alb=vC.rgb; vec3 q=normalize(vO);
  if(uKind==1){ vec3 g=fract(q*6.)-.5; float d=dot(g,g); alb*=.86+.14*smoothstep(.05,.16,d); }
  if(uKind==2){ float b=-1.; for(int i=0;i<48;i++) b=max(b,dot(q,uSeam[i])); float w=fwidth(b)+.0004; alb=mix(alb,vec3(.62,.03,.03),smoothstep(.9965-w,.9965+w,b)); }
  if(uKind==3){ float w=fwidth(q.z)+.01; alb=mix(vec3(.9),alb,smoothstep(.13-w,.13+w,abs(q.z))); }
  float ao=mix(.5,1.,smoothstep(-1.,.3,n.z));
  vec3 c=lit(alb,n,1.,ao)+lin(vec3(.35,.6,.3))*max(-n.z,0.)*.3*alb;
  vec3 h=normalize(uSun-v); c+=uSunCol*pow(max(dot(n,h),0.),46.)*.3;
  o=vec4(tone(haze(c,vP)),1.);
}`;

export const SKY_VS = `#version 300 es
in vec2 aQ; uniform mat4 uInv; out vec3 vD; uniform float uFlip;
void main(){ vec4 a=uInv*vec4(aQ,1.,1.), b=uInv*vec4(aQ,-1.,1.); vD=a.xyz/a.w-b.xyz/b.w; gl_Position=vec4(aQ,.99999,1.); }`;
export const SKY_FS = `
in vec3 vD; out vec4 o; uniform float uCloud; uniform vec2 uFwd;
vec4 snz(vec2 p){ vec2 q=p*256.-.5,i=floor(q),f=fract(q); f=f*f*f*(f*(f*6.-15.)+10.); return nz((i+f+.5)/256.); }
float dens(vec2 p){
  float n=snz(p*.035).r*.6+snz(p*.09+.4).g*.26+snz(p*.23).g*.12+snz(p*.5).b*.07;
  return n;
}
void main(){
  vec3 d=normalize(vD); if(d.z<0.) d.z=0.; vec3 c=skyGrad(d);
  float s=max(dot(d,uSun),0.);
  c+=uSunCol*smoothstep(.9991,.9995,s)*3.;
  float h=max(d.z,.0);
  vec2 p=d.xy/(h+.16)*(false?2.6:2.1)+uTime*.004;
  float th=mix(.66,.44,uCloud);
  if(true){
    /* rounded cumulus: soft balls, lit from the sun's side, flat underneath */
    vec2 a2=vec2(atan(dot(d.xy,vec2(-uFwd.y,uFwd.x)),dot(d.xy,uFwd)),d.z);
    for(int k=0;k<7;k++){
      float fk=float(k); vec2 cc=vec2(fract(fk*.618+.12+uTime*.0006)*.8-.4,.07+.17*fract(fk*.37+.55)); float sc=.012+.042*cc.y/.24;
      if(abs(a2.x-cc.x)>sc*3.2||abs(a2.y-cc.y)>sc*2.) continue;
      float best=-1.; vec3 nn=vec3(0.); float cov=0.;
      for(int j=0;j<9;j++){ float fj=float(j); float ux=(fj/4.-1.)*.9+(fract(sin(fk*3.1+fj*12.9)*91.7)-.5)*.35; float h1=fract(sin(fk*17.3+fj*7.1)*437.5);
        float r=sc*(.34+.62*(1.-ux*ux))*(.7+.5*h1); vec2 o2=cc+vec2(ux*sc*1.9,r*.55+(1.-ux*ux)*sc*.45*h1);
        vec2 e=(a2-o2)/r; e.y*=1.08; float q=1.-dot(e,e); cov=max(cov,smoothstep(0.,.09,q)); if(q>0.&&q*r*r>best){best=q*r*r; nn=vec3(e,sqrt(q));} }
      cov*=smoothstep(-.12,.1,(a2.y-cc.y)/sc);
      float l=clamp(dot(normalize(nn),normalize(vec3(-.55,.75,.35)))*.5+.55,0.,1.); l*=.72+.28*smoothstep(-.1,1.1,(a2.y-cc.y)/sc);
      vec3 cl=mix(vec3(.62,.8,1.12),vec3(2.1,2.05,1.95),l);
      c=mix(c,mix(cl,uSkyLow*1.75,.35*exp(-h*8.)),cov);
    }
    o=vec4(tone(c),1.); return;
  }
  float a=dens(p); float soft=false?.17:.075;
  float m=smoothstep(th,th+soft,a);
  if(m>0.){
    float t2=dens(p+normalize(uSun.xy+1e-4)*.55);
    float l=clamp(.5+(a-t2)*(false?3.2:3.6),0.,1.);
    vec3 cl=mix(mix(uSkyTop,uSkyLow,.7)*.92+.05,uSunCol*.42+uSkyLow*.45,l);
    cl=mix(cl,uSkyLow,exp(-h*9.)*.6);
    c=mix(c,cl,m*smoothstep(.015,.11,h)*(false?.88:.96));
  }
  o=vec4(tone(c),1.);
}`;

export const WATER_FS = `
uniform sampler2D uRefl; uniform vec2 uRes; uniform vec3 cWater,cDeep; uniform float uHasRefl;
in vec3 vP; in vec3 vN; in vec2 vSd; out vec4 o;
void main(){
  vec3 v=vP-uCam; float D=length(v); v/=D;
  float shoreD=-1e3;
  for(int i=0;i<uPondN;i++) shoreD=max(shoreD,-ell(uPond[i],uPondR[i],vP.xy));
  if(uIsle.z>0.) shoreD=min(shoreD,ell(uIsle,uIsleR,vP.xy));
  float t=uTime*.03;
  vec4 a=nz(vP.xy/41.+vec2(t,t*.6)*.3), b=nz(vP.xy/17.-vec2(t*1.3,-t)*.3), c0=nz(vP.xy/31.+t*.3);
  float amp=(false?.055:.04)*exp(-D/170.);
  vec2 sl=(vec2(a.r+b.r,a.g+b.g)-vec2(.98,.98))*amp;
  vec3 n=normalize(vec3(sl,1.));
  float fr=.03+.97*pow(1.-max(dot(n,-v),0.),5.); fr=clamp(fr,0.,false?.8:.5);
  vec2 uv=gl_FragCoord.xy/uRes+vec2(sl.x*.5,sl.y*1.1);
  vec3 re=uHasRefl>.5?pow(texture(uRefl,clamp(uv,.002,.998)).rgb,vec3(2.2))*1.35:skyGrad(reflect(v,n));
  float dep=smoothstep(0.,false?5.:7.5,shoreD);
  vec3 body=mix(cWater,cDeep,dep)*(.8+.4*c0.r);
  float sh=mix(.55,1.,shadow(vP,vec3(0,0,1)));
  body*=sh*(uSunCol*.62*uSun.z+uAmbUp*.8);
  vec3 c=mix(body,re,fr);
  vec3 h=normalize(uSun-v); float sp=pow(max(dot(n,h),0.),false?900.:380.);
  c+=uSunCol*sp*(false?2.2:1.6)*sh;
  /* foam lapping at the bank */
  float w=shoreD+(a.r-.5)*.9+sin(uTime*.9+a.g*6.)*.12;
  float foam=(1.-smoothstep(.12,.32,w));
  if(true) foam=max(foam,(1.-smoothstep(.0,.09,abs(w-1.05)))*.6*smoothstep(.42,.6,b.g+.1)), foam=max(foam,(1.-smoothstep(.0,.07,abs(w-2.1)))*.3*smoothstep(.5,.6,a.g));
  c=mix(c,vec3(.95)*(uSunCol*.3+uAmbUp*.7)*sh,foam*(false?.35:.85));
  o=vec4(tone(haze(c,vP)),1.);
}`;
