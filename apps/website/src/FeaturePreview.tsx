interface FeaturePreviewProps {
  image: string;
  alt: string;
  title?: string;
  caption: string;
  href?: string;
  priority?: boolean;
}

export function FeaturePreview({ image, alt, title, caption, href, priority }: FeaturePreviewProps) {
  return (
    <figure className="feature-preview">
      <picture>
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
        {title && <strong>{title}</strong>}
        {href ? <a href={href}>{caption}</a> : <span>{caption}</span>}
      </figcaption>
    </figure>
  );
}
