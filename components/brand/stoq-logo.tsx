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
  const height = Math.round((width * light.height) / light.width);
  const props = { alt: "StoQ", width, height, unoptimized, style: { width, height: "auto" } } as const;
  if (tone === "on-dark") {
    return <Image src={dark} {...props} preload={preload} className={cn("block shrink-0", className)} />;
  }
  return (
    <>
      <Image src={light} {...props} preload={preload} className={cn("block shrink-0 dark:hidden", className)} />
      <Image src={dark} {...props} className={cn("hidden shrink-0 dark:block", className)} />
    </>
  );
}

/** The full logo, mark and "StoQ"; `width` in CSS pixels. */
export function StoqLogo({ width, ...rest }: Common & { width: number }) {
  return <Pair light={logo} dark={logoLight} width={width} {...rest} />;
}

/** The mark alone; `height` in CSS pixels. */
export function StoqMark({ height, ...rest }: Common & { height: number }) {
  return <Pair light={mark} dark={markLight} width={Math.round((height * mark.width) / mark.height)} {...rest} />;
}
