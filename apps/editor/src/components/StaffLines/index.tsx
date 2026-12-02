interface StaffLinesProps {
  top: number;
  spacing: number;
  width: number;
  extension: number;
  opacity?: number;
}

export function StaffLines({ top, spacing, width, extension, opacity }: StaffLinesProps) {
  return [0, 1, 2, 3, 4].map((i) => (
    <line
      key={i}
      x1={-extension}
      y1={top + i * spacing}
      x2={width + extension}
      y2={top + i * spacing}
      stroke="currentColor"
      strokeWidth={0.5}
      opacity={opacity}
    />
  ));
}
