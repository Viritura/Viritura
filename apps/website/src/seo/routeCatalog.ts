export const SITE_ORIGIN = "https://viritura.com";

export interface SeoRoute {
  path: string;
  renderPath?: string;
  title: string;
  description: string;
  canonicalPath: string;
  indexable: boolean;
  outputPath?: string;
}

const publicRoutes: readonly SeoRoute[] = [
  {
    path: "/",
    title: "Free Music Notation Software for Scores & Parts | Viritura",
    description:
      "Write, engrave, and share music for free in your browser. Edit the conductor score or a player's part and keep both in sync.",
    canonicalPath: "/",
    indexable: true,
  },
  {
    path: "/mnx",
    title: "MNX Music Notation Format: Guide, Examples and Tools | Viritura",
    description:
      "Learn what the MNX music notation format is, how MNX differs from MusicXML, and how to inspect and edit MNX in your browser.",
    canonicalPath: "/mnx",
    indexable: true,
  },
  {
    path: "/mnx/playground",
    title: "Online MNX Editor and Engraving Playground | Viritura",
    description:
      "Edit 52 MNX documentation examples in the browser and inspect live output from Viritura's Rust and WebAssembly engraving engine.",
    canonicalPath: "/mnx/playground",
    indexable: true,
  },
  {
    path: "/mnx/converter",
    title: "Convert MusicXML and Finale Files to MNX Online | Viritura",
    description:
      "Convert MusicXML, MXL, and Finale .musx files to the open MNX format in your browser, without Finale. Preview the engraved score and download MNX.",
    canonicalPath: "/mnx/converter",
    indexable: true,
  },
  {
    path: "/mnx/feature-support",
    title: "MNX and MusicXML Feature Support | Viritura",
    description:
      "Explore the music notation taxonomy and compare MNX, MusicXML, Viritura engraving, and Viritura MusicXML/MXL importer support.",
    canonicalPath: "/mnx/feature-support",
    indexable: true,
  },
  {
    path: "/mnx/examples",
    title: "MNX Examples and Engraving Library | Viritura",
    description:
      "Browse rendered MNX notation examples covering the open specification, Viritura extensions, and engraving behavior.",
    canonicalPath: "/mnx/examples/",
    indexable: true,
  },
  {
    path: "/docs",
    title: "Getting Started | Viritura Documentation",
    description:
      "Set up Viritura and learn the essential workflows for creating, editing, reviewing, and sharing music.",
    canonicalPath: "/docs",
    indexable: true,
  },
  {
    path: "/docs/instruments-and-scores",
    title: "Scores, Parts, & Layouts | Viritura Documentation",
    description: "Manage instruments, full and section scores, instrumental parts, and layouts in Viritura.",
    canonicalPath: "/docs/instruments-and-scores",
    indexable: true,
  },
  {
    path: "/docs/percussion-maps",
    title: "Percussion Maps | Viritura Documentation",
    description: "Configure percussion maps and notation for unpitched instruments in Viritura documents.",
    canonicalPath: "/docs/percussion-maps",
    indexable: true,
  },
  {
    path: "/docs/note-entry",
    title: "Note Entry | Viritura Documentation",
    description: "Enter notes, rests, note chords, tuplets, and other musical events efficiently in Viritura.",
    canonicalPath: "/docs/note-entry",
    indexable: true,
  },
  {
    path: "/docs/chord-symbols",
    title: "Chord Symbols | Viritura Documentation",
    description: "Enter, edit, place, and style chord symbols and harmonic progressions in Viritura.",
    canonicalPath: "/docs/chord-symbols",
    indexable: true,
  },
  {
    path: "/docs/lyrics",
    title: "Lyrics | Viritura Documentation",
    description: "Enter, organize, edit, and import multi-line lyrics in Viritura.",
    canonicalPath: "/docs/lyrics",
    indexable: true,
  },
  {
    path: "/docs/notation-and-editing",
    title: "Notation and Editing | Viritura Documentation",
    description: "Edit pitches, rhythms, articulations, directions, and other notation in a Viritura document.",
    canonicalPath: "/docs/notation-and-editing",
    indexable: true,
  },
  {
    path: "/docs/engraving-and-layout",
    title: "Engraving and Layout | Viritura Documentation",
    description: "Control engraving, spacing, page layout, condensing, and score appearance in Viritura.",
    canonicalPath: "/docs/engraving-and-layout",
    indexable: true,
  },
  {
    path: "/docs/playback-and-piano-roll",
    title: "Playback, Mixer, & Piano Roll | Viritura Documentation",
    description: "Use score playback, mixer controls, sound profiles, and the piano roll in Viritura.",
    canonicalPath: "/docs/playback-and-piano-roll",
    indexable: true,
  },
  {
    path: "/docs/click",
    title: "Click Sessions | Viritura Documentation",
    description: "Practice and record with score-following click tracks, countoffs, and shared setlists in Viritura.",
    canonicalPath: "/docs/click",
    indexable: true,
  },
  {
    path: "/docs/scoring-to-picture",
    title: "Scoring to Picture | Viritura Documentation",
    description: "Synchronize a Viritura document with video, timecode, markers, and picture-in-picture workflows.",
    canonicalPath: "/docs/scoring-to-picture",
    indexable: true,
  },
  {
    path: "/docs/collaboration",
    title: "Collaboration | Viritura Documentation",
    description: "Collaborate on a Viritura document with shared editing, presence, awareness, and review workflows.",
    canonicalPath: "/docs/collaboration",
    indexable: true,
  },
  {
    path: "/docs/mcp",
    title: "MCP Integration | Viritura Documentation",
    description: "Connect MCP-compatible tools to inspect music, analyze a document, and propose reviewable changes.",
    canonicalPath: "/docs/mcp",
    indexable: true,
  },
  {
    path: "/docs/viewing-and-review",
    title: "Viewing and Review | Viritura Documentation",
    description:
      "View, compare, annotate, and review music in Viritura while keeping feedback attached to the document.",
    canonicalPath: "/docs/viewing-and-review",
    indexable: true,
  },
  {
    path: "/docs/publishing-and-export",
    title: "Publishing and Export | Viritura Documentation",
    description: "Prepare scores and instrumental parts for publishing, printing, sharing, and export from Viritura.",
    canonicalPath: "/docs/publishing-and-export",
    indexable: true,
  },
  {
    path: "/docs/settings-and-import",
    title: "Settings and Import | Viritura Documentation",
    description: "Configure Viritura and import existing notation documents into an open music workflow.",
    canonicalPath: "/docs/settings-and-import",
    indexable: true,
  },
  {
    path: "/docs/keyboard-shortcuts",
    title: "Keyboard and Mouse Shortcuts | Viritura Documentation",
    description: "Reference Viritura's keyboard shortcuts, mouse gestures, and efficient notation editing controls.",
    canonicalPath: "/docs/keyboard-shortcuts",
    indexable: true,
  },
  {
    path: "/developers",
    title: "Viritura for Developers: Embed MNX Music Notation",
    description:
      "Embed Viritura's MNX music notation renderer in your own web page, editor, or extension, and choose the right package.",
    canonicalPath: "/developers",
    indexable: true,
  },
  {
    path: "/developers/score-viewer",
    title: "Score Viewer | Viritura Developers",
    description:
      "Embed a scrollable, zoomable MNX score in any web page with the framework-free Viritura score viewer.",
    canonicalPath: "/developers/score-viewer",
    indexable: true,
  },
  {
    path: "/developers/score-engine",
    title: "Score Engine | Viritura Developers",
    description:
      "Lay out, paint, hit-test, and export MNX music notation, and build playback timelines with the Viritura score engine.",
    canonicalPath: "/developers/score-engine",
    indexable: true,
  },
  {
    path: "/developers/score-viewer-react",
    title: "Score Viewer React | Viritura Developers",
    description: "Render MNX music notation in React with Viritura's ScoreViewer and ScoreView components and hooks.",
    canonicalPath: "/developers/score-viewer-react",
    indexable: true,
  },
];

const accountRoutes: readonly SeoRoute[] = [
  ["/signup", "Create an Account | Viritura", undefined],
  ["/signup/check-email", "Check Your Email | Viritura", "/signup/check-email?email=prerender%40viritura.com"],
  ["/auth/verify", "Verify Your Email | Viritura", "/auth/verify?uid=prerender&token=prerender"],
  ["/auth/forgot-password", "Reset Your Password | Viritura", undefined],
  ["/auth/reset-password", "Choose a New Password | Viritura", "/auth/reset-password?uid=prerender&token=prerender"],
  [
    "/auth/2fa-recovery",
    "Recover Two-Factor Authentication | Viritura",
    "/auth/2fa-recovery?uid=prerender&token=prerender",
  ],
  [
    "/auth/confirm-email-change",
    "Confirm Your Email Change | Viritura",
    "/auth/confirm-email-change?uid=prerender&email=prerender%40viritura.com&token=prerender",
  ],
].map(([path, title, renderPath]) => ({
  path: path!,
  renderPath,
  title: title!,
  description: "Secure Viritura account workflow.",
  canonicalPath: path!,
  indexable: false,
}));

const notFoundRoute: SeoRoute = {
  path: "/404",
  title: "Page Not Found | Viritura",
  description: "The requested Viritura page could not be found.",
  canonicalPath: "/404",
  indexable: false,
  outputPath: "404.html",
};

export const staticRoutes: readonly SeoRoute[] = [...publicRoutes, ...accountRoutes, notFoundRoute];
export const sitemapRoutes: readonly SeoRoute[] = publicRoutes.filter((route) => route.indexable);

export function findSeoRoute(pathname: string): SeoRoute {
  const normalizedPath = pathname.replace(/\/$/, "") || "/";
  return staticRoutes.find((route) => route.path === normalizedPath) ?? notFoundRoute;
}

export function canonicalUrl(route: SeoRoute): string {
  return new URL(route.canonicalPath, SITE_ORIGIN).href;
}
