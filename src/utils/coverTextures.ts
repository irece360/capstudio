import type { CSSProperties } from "react";
import type { CoverTexture } from "../types";

export function getCoverTextureStyle(
  texture: CoverTexture,
  intensity = 0.45
): CSSProperties {
  const k = Math.max(0.05, Math.min(1, intensity));
  switch (texture) {
    case "grid":
      return {
        backgroundImage: `linear-gradient(to right, rgba(255,255,255,${(k * 0.18).toFixed(
          3
        )}) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,${(
          k * 0.18
        ).toFixed(3)}) 1px, transparent 1px)`,
        backgroundSize: "36px 36px",
      };
    case "dots":
      return {
        backgroundImage: `radial-gradient(rgba(255,255,255,${(k * 0.34).toFixed(
          3
        )}) 1.25px, transparent 1.25px)`,
        backgroundSize: "20px 20px",
      };
    case "stripes":
      return {
        backgroundImage: `repeating-linear-gradient(-45deg, rgba(255,255,255,${(
          k * 0.14
        ).toFixed(3)}) 0px, rgba(255,255,255,${(k * 0.14).toFixed(
          3
        )}) 1px, transparent 1px, transparent 16px)`,
      };
    case "vignette":
      return {
        background: `radial-gradient(circle at center, rgba(255,255,255,0.06) 0%, rgba(0,0,0,${(
          k * 0.85
        ).toFixed(3)}) 100%)`,
      };
    case "grain":
      return {
        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E")`,
        opacity: Math.min(0.42, k * 0.34),
        mixBlendMode: "overlay",
      };
    case "paper":
      return {
        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 220 220' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.06' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)' opacity='1'/%3E%3C/svg%3E")`,
        opacity: Math.min(0.48, k * 0.4),
        mixBlendMode: "soft-light",
      };
    default:
      return {};
  }
}
