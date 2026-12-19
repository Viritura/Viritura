import type { ReactNode } from "react";

interface FeaturePreviewProps {
  imageId?: string;
  imageContent?: ReactNode;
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
  imageContent,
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
      {imageContent ?? <FeaturePreviewImage imageId={imageId} image={image} alt={alt} priority={priority} />}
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

export function FeaturePreviewImage({
  imageId,
  image,
  alt,
  priority,
  loading,
  draggable,
}: Pick<FeaturePreviewProps, "imageId" | "image" | "alt" | "priority"> & {
  loading?: "eager" | "lazy";
  draggable?: boolean;
}) {
  return (
    <picture id={imageId}>
      <source srcSet={`/${image}.webp`} type="image/webp" />
      <img
        src={`/${image}.png`}
        alt={alt}
        width={1600}
        height={900}
        loading={loading ?? (priority ? "eager" : "lazy")}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        draggable={draggable}
      />
    </picture>
  );
}
