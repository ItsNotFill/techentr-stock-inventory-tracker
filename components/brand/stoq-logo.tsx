import Image, { type StaticImageData } from "next/image";
import logo from "@/public/brand/stoq-logo.png";
import logoLight from "@/public/brand/stoq-logo-light.png";
import mark from "@/public/brand/stoq-mark.png";
import markLight from "@/public/brand/stoq-mark-light.png";
import { cn } from "@/lib/utils";

/**
 * The StoQ logo and mark (DECISIONS.md 111). One size is given, the other
 * follows the file's aspect ratio, so the logo is never stretched. Clear space
 * around it is the caller's margin.
 *
 * tone "auto": the dark-green files on light surfaces, the -light files once
 * dark mode is on. tone "on-dark": always the -light files (the dark green
 * sidebar).
 */
type Tone = "auto" | "on-dark";

type Common = {
  tone?: Tone;
  className?: string;
  /** Above the fold on a screen where it is the first thing seen. */
  preload?: boolean;
  /** Serve the file itself, not the image optimiser (the precached offline screen). */
  unoptimized?: boolean;
};

function Pair({
  light,
  dark,
  width,
  tone = "auto",
  className,
  preload,
  unoptimized,
}: Common & { light: StaticImageData; dark: StaticImageData; width: number }) {
  // The box is drawn at the original file's exact ratio. Not `height: auto`: the optimiser rounds
  // the height of the smaller copy it serves (a 64 px wide mark comes back 70 px tall instead of
  // 69.3), which would stretch the logo by about 1%. The attributes are the same size rounded.
  const exactHeight = (width * light.height) / light.width;
  const props = {
    width: Math.round(width),
    height: Math.round(exactHeight),
    unoptimized,
    style: { width, height: exactHeight },
  } as const;
  if (tone === "on-dark") {
    return <Image src={dark} alt="StoQ" {...props} preload={preload} className={cn("block shrink-0", className)} />;
  }
  return (
    <>
      <Image src={light} alt="StoQ" {...props} preload={preload} className={cn("block shrink-0 dark:hidden", className)} />
      <Image src={dark} alt="StoQ" {...props} className={cn("hidden shrink-0 dark:block", className)} />
    </>
  );
}

/** The full logo, mark and "StoQ"; `width` in CSS pixels. */
export function StoqLogo({ width, ...rest }: Common & { width: number }) {
  return <Pair light={logo} dark={logoLight} width={width} {...rest} />;
}

/** The mark alone; `height` in CSS pixels. */
export function StoqMark({ height, ...rest }: Common & { height: number }) {
  return <Pair light={mark} dark={markLight} width={(height * mark.width) / mark.height} {...rest} />;
}
