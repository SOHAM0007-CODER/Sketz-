// All sound is synthesised in the browser: rolling wheels, wind, splashes and chimes.
export function createSound() {
  let ctx = null, master, roll, rollTone, wind, windTone, water, hiss, muted = false;
  function start() {
    if (ctx) { ctx.resume(); return; }
    try { ctx = new AudioContext(); } catch { return; }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : .6;
    master.connect(ctx.destination);
    hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const loop = (type, frequency) => {
      const source = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = hiss; source.loop = true;
      tone.type = type; tone.frequency.value = frequency; gain.gain.value = 0;
      source.connect(tone).connect(gain).connect(master);
      source.start();
      return [gain.gain, tone.frequency];
    };
    [roll, rollTone] = loop("lowpass", 200);
    [wind, windTone] = loop("bandpass", 700);
    [water] = loop("highpass", 2400);
  }
  const glide = (param, value, time = .08) => param.setTargetAtTime(value, ctx.currentTime, time);
  function ride(speed, grounded, wet, sliding) {
    if (!ctx) return;
    const pace = speed / 28;
    glide(roll, grounded ? .10 + pace * .32 + (sliding ? .22 : 0) : 0, .04);
    glide(rollTone, 140 + pace * 620 + (sliding ? 900 : 0));
    glide(wind, pace * pace * .30);
    glide(windTone, 420 + pace * 900);
    glide(water, wet && grounded ? .06 + pace * .13 : 0, .05);
  }
  function hush() { if (ctx) for (const gain of [roll, wind, water]) glide(gain, 0, .12); }
  function thump(strength = 1, wet = false) {
    if (!ctx) return;
    const source = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), gain = ctx.createGain(), t = ctx.currentTime;
    source.buffer = hiss; tone.type = wet ? "bandpass" : "lowpass"; tone.frequency.value = wet ? 1800 : 260;
    gain.gain.setValueAtTime(.9 * strength, t);
    gain.gain.exponentialRampToValueAtTime(.001, t + (wet ? .38 : .18));
    source.connect(tone).connect(gain).connect(master);
    source.start(t, Math.random()); source.stop(t + .45);
  }
  function chime(...notes) {
    if (!ctx) return;
    notes.forEach((note, i) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + i * .075;
      osc.type = "triangle"; osc.frequency.value = 440 * 2 ** (note / 12);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(.16, t + .012);
      gain.gain.exponentialRampToValueAtTime(.001, t + .42);
      osc.connect(gain).connect(master);
      osc.start(t); osc.stop(t + .45);
    });
  }
  return { start, ride, hush, thump, chime, toggle() { muted = !muted; if (ctx) glide(master.gain, muted ? 0 : .6, .02); return muted; } };
}
