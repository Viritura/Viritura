interface FeaturePreviewProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  title?: string;
  caption: string;
  href?: string;
  priority?: boolean;
}

export function FeaturePreview({ src, alt, width, height, title, caption, href, priority }: FeaturePreviewProps) {
  return (
    <figure className="feature-preview">
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
      />
      <figcaption className="feature-preview-caption">
        {title && <strong>{title}</strong>}
        {href ? <a href={href}>{caption}</a> : <span>{caption}</span>}
      </figcaption>
    </figure>
  );
}
