export const CONFIG = {
  laps: 3,
  racerCount: 8,
  trackSamples: 2400,
  halfWidth: 20,
  gravity: 34,
  boatRadius: 2.0,
};

// Stat (1-5) -> physics values
export const statToMaxSpeed = (s) => 50 + s * 3.2;   // 53 .. 66
export const statToAccel = (a) => 13 + a * 5.5;      // 18.5 .. 40.5
export const statToTurn = (h) => 1.3 + h * 0.17;     // rad/s
export const statToMass = (w) => 0.8 + w * 0.3;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
export const lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t;
