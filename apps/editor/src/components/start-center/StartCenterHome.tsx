import { File, FolderGit2, FolderOpen, Music, X } from "lucide-react";
import { Button, IconButton, ListRow } from "@viritura/ui";
import { SCORE_SAMPLES, type ScoreSample } from "../../scoreSamples";
import type { RecentScore } from "../../store/recentScores";
import { formatRelative, type RecentScoreGroup } from "./recentProjects";
import styles from "../StartCenter.module.css";

export function StartCenterHome({
  groups,
  totalCount,
  projectsSupported,
  onCreate,
  onSelectRecent,
  onForgetRecent,
  onSelectSample,
}: {
  groups: RecentScoreGroup[];
  totalCount: number;
  projectsSupported: boolean;
  onCreate: () => void;
  onSelectRecent: (entry: RecentScore) => void;
  onForgetRecent: (id: string) => void;
  onSelectSample: (sample: ScoreSample) => void;
}) {
  return (
    <>
      {totalCount === 0 ? (
        <EmptyRecentState canCreate={projectsSupported} onCreate={onCreate} />
      ) : (
        <div className={styles.list} role="list">
          {groups.map((group) => (
            <div key={group.label}>
              <div className={styles.groupLabel}>{group.label}</div>
              {group.items.map((entry) => (
                <ScoreRow key={entry.id} entry={entry} onSelect={onSelectRecent} onForget={onForgetRecent} />
              ))}
            </div>
          ))}
        </div>
      )}

      <section className={styles.samples} aria-labelledby="start-center-samples">
        <div id="start-center-samples" className={styles.groupLabel}>
          Samples
        </div>
        <div className={styles.list}>
          {SCORE_SAMPLES.map((sample) => (
            <SampleRow key={sample.id} sample={sample} onSelect={onSelectSample} />
          ))}
        </div>
      </section>
    </>
  );
}

function EmptyRecentState({ canCreate, onCreate }: { canCreate: boolean; onCreate: () => void }) {
  return (
    <section className={styles.emptyState}>
      <div className={styles.emptyStateBody}>
        <h3>Start a new project</h3>
        <p>Create a blank score, or open a sample below.</p>
        <Button variant="cta" onClick={onCreate} disabled={!canCreate}>
          Create project
        </Button>
      </div>
      <div className={styles.emptyStateFolio} aria-hidden="true">
        <span className={styles.emptyStateFolioBack} />
        <span className={styles.emptyStateFolioPage}>
          <img src="/reference-images/grand-staff.png" alt="" draggable={false} />
        </span>
      </div>
    </section>
  );
}

function SampleRow({ sample, onSelect }: { sample: ScoreSample; onSelect: (sample: ScoreSample) => void }) {
  return (
    <ListRow
      className={styles.item}
      onClick={() => onSelect(sample)}
      leading={
        <span className={styles.itemIconWrap}>
          <Music className={styles.itemIcon} aria-hidden="true" />
        </span>
      }
    >
      <span className={styles.itemBody}>
        <span className={styles.itemName}>{sample.title}</span>
        <span className={styles.itemMeta}>{sample.description}</span>
      </span>
    </ListRow>
  );
}

function ScoreRow({
  entry,
  onSelect,
  onForget,
}: {
  entry: RecentScore;
  onSelect: (e: RecentScore) => void;
  onForget: (id: string) => void;
}) {
  const isProject = Boolean(entry.vcs);
  const title = entry.vcs?.rootName ?? entry.scoreName;
  return (
    <div
      role="listitem"
      className={styles.item}
      onClick={() => onSelect(entry)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(entry);
        }
      }}
      tabIndex={0}
    >
      <div className={styles.itemIconWrap}>
        {entry.vcs?.versioned === false ? (
          <FolderOpen className={styles.itemIcon} aria-hidden="true" />
        ) : isProject ? (
          <FolderGit2 className={styles.itemIcon} aria-hidden="true" />
        ) : (
          <File className={styles.itemIcon} aria-hidden="true" />
        )}
      </div>
      <div className={styles.itemBody}>
        <div className={styles.itemName}>{title}</div>
        <div className={styles.itemMeta}>
          <span className={isProject ? styles.itemBadgeProject : styles.itemBadge}>
            {isProject ? "Project" : "File"}
          </span>
          {isProject && <span>{entry.vcs!.scoreRelPath}</span>}
          {isProject && <span>·</span>}
          <span>{formatRelative(entry.lastOpened)}</span>
        </div>
      </div>
      <IconButton
        tooltip={`Remove ${title} from recents`}
        onClick={(e) => {
          e.stopPropagation();
          onForget(entry.id);
        }}
        size="sm"
      >
        <X size={14} />
      </IconButton>
    </div>
  );
}
