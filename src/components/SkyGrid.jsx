import React, { useEffect, useRef } from "react";

// Dekorasi saja: panel biru dengan grid yang menyala dan melengkung ke arah pointer.
export default function SkyGrid() {
  const ref = useRef(null);

  useEffect(() => {
    const c = ref.current;
    const ctx = c.getContext("2d");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let mx = -999, my = -999, raf = 0;

    const bend = (x, y) => {
      const dx = mx - x, dy = my - y, r = Math.hypot(dx, dy);
      const f = r < 150 ? (1 - r / 150) ** 2 * 0.35 : 0;
      return [x + dx * f, y + dy * f];
    };
    const draw = () => {
      raf = 0;
      const w = c.clientWidth, h = c.clientHeight, d = window.devicePixelRatio || 1;
      c.width = w * d;
      c.height = h * d;
      ctx.scale(d, d);
      ctx.beginPath();
      for (let x = 0; x <= w + 32; x += 32)
        for (let y = 0; y <= h; y += 8) ctx[y ? "lineTo" : "moveTo"](...bend(x, y));
      for (let y = 0; y <= h; y += 32)
        for (let x = 0; x <= w + 8; x += 8) ctx[x ? "lineTo" : "moveTo"](...bend(x, y));
      ctx.strokeStyle = "rgba(255,255,255,.14)";
      ctx.stroke();
      const glow = ctx.createRadialGradient(mx, my, 0, mx, my, 160);
      glow.addColorStop(0, "rgba(255,255,255,.75)");
      glow.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = glow;
      ctx.stroke();
    };
    const queue = () => { raf = raf || requestAnimationFrame(draw); };
    const move = (e) => {
      const b = c.getBoundingClientRect();
      mx = e.clientX - b.left;
      my = e.clientY - b.top;
      queue();
    };
    const ro = new ResizeObserver(queue);
    ro.observe(c);
    if (!still) window.addEventListener("pointermove", move);
    return () => {
      ro.disconnect();
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, []);

  return <div className="sky" aria-hidden="true"><canvas ref={ref} /></div>;
}
