import type { ReactNode } from "react";

interface FeaturePreviewProps {
  imageId?: string;
  image: string;
  alt: string;
  title?: string;
  caption: string;
  captionLive?: "off" | "polite";
  captionActions?: ReactNode;
  href?: string;
  priority?: boolean;
}

export function FeaturePreview({
  imageId,
  image,
  alt,
  title,
  caption,
  captionLive,
  captionActions,
  href,
  priority,
}: FeaturePreviewProps) {
  const captionId = imageId ? `${imageId}-caption` : undefined;

  return (
    <figure className="feature-preview" aria-labelledby={captionId}>
      <picture id={imageId}>
        <source srcSet={`/${image}.webp`} type="image/webp" />
        <img
          src={`/${image}.png`}
          alt={alt}
          width={1600}
          height={900}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
        />
      </picture>
      <figcaption className="feature-preview-caption">
        <div
          className="feature-preview-caption-copy"
          id={captionId}
          aria-live={captionLive}
          aria-atomic={captionLive ? true : undefined}
        >
          {title && <strong>{title}</strong>}
          {href ? <a href={href}>{caption}</a> : <span>{caption}</span>}
        </div>
        {captionActions}
      </figcaption>
    </figure>
  );
}
