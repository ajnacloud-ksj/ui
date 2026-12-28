import { type ReactNode, useState } from "react";

import { type Brand, LOGO_REFERRER_POLICY, logoMark } from "./brand";

export interface BrandLogoProps {
  /** The brand of `useOrgBrand`; null while it is not known (a placeholder is shown). */
  brand: Brand | null;
  /** Size and corner classes, shared by the image and everything that stands in its place. */
  className: string;
  /** Classes for the image only. @default "object-contain" */
  imageClassName?: string;
  /** The app's own mark (an icon, for example), shown with no organisation logo. */
  fallback?: ReactNode;
  /** Put the image on a light plate, for a dark surface. @default false */
  plate?: boolean;
  /** The image's text. Pass "" when the name is visible next to the logo. @default the name */
  alt?: string;
}

const CENTER = "inline-flex items-center justify-center";
const INITIAL =
  "bg-ajna-primary text-sm font-semibold text-ajna-primary-foreground";
const PLATE = "box-border bg-white p-1";

/** The first character of the name, whole (a character can be two code units). */
function initialOf(name: string): string {
  return (Array.from(name.trim())[0] ?? "").toUpperCase();
}

/**
 * The logo next to the brand's name: a plain `<img>` that sends no referrer. While the logo
 * loads, an empty placeholder of the same size stands in its place. A logo that cannot be shown
 * gives the organisation's initial, or the app's own mark with no organisation; it never gives
 * a broken image.
 */
export function BrandLogo({
  brand,
  className,
  imageClassName = "object-contain",
  fallback,
  plate = false,
  alt,
}: BrandLogoProps) {
  // An address whose <img> failed after the load check passed.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const mark = brand ? logoMark(brand, brokenUrl) : "pending";

  if (!brand || mark === "pending") {
    return <span aria-hidden="true" className={className} />;
  }
  if (mark === "image" && brand.logoUrl) {
    const logoUrl = brand.logoUrl;
    const image = (
      <img
        src={logoUrl}
        alt={alt ?? brand.name}
        referrerPolicy={LOGO_REFERRER_POLICY}
        className={
          plate
            ? `h-full w-full ${imageClassName}`
            : `${className} ${imageClassName}`
        }
        onError={() => setBrokenUrl(logoUrl)}
      />
    );
    return plate ? (
      <span className={`${className} ${CENTER} ${PLATE}`}>{image}</span>
    ) : (
      image
    );
  }
  if (mark === "own" && fallback !== undefined) return <>{fallback}</>;
  return (
    <span
      role="img"
      aria-label={brand.name}
      className={`${className} ${CENTER} ${INITIAL}`}
    >
      {initialOf(brand.name)}
    </span>
  );
}
