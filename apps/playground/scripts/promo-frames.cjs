// Which picture each frame of a cut shows: shared by filming and editing.
const FPS = 30;

/** The filmed picture for a scene `t` seconds into the video. */
function pictureAt(cut, t) {
  const s = cut.scenes.find((x) => t >= x.at && t < x.to) ?? cut.scenes.at(-1);
  const own = s.angle === "fly" || s.angle === "look";
  // (Once it has come to rest, one picture does.)
  const el = Math.min(s.el + (t - s.at) * s.rate, own ? 1 : cut.shots[s.shot].sec + 0.02);
  // (To the millisecond of the shot, or a hundred-thousandth of a camera's own move.)
  const fine = own ? 1e5 : 1e3;
  const key = Math.max(0, Math.round(el * fine));
  return {
    shot: s.shot,
    angle: s.angle,
    el: key / fine,
    path: `${s.shot}-${s.angle}/${String(key).padStart(6, "0")}.jpg`,
  };
}

const framesOf = (cut) =>
  Array.from({ length: Math.round(cut.length * FPS) }, (_, k) => pictureAt(cut, k / FPS));

module.exports = { FPS, framesOf, pictureAt };
