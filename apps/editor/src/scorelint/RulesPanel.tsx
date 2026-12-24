import { IconButton, Select, Tooltip } from "@viritura/ui";
import { FileJson, RotateCw, Wrench } from "lucide-react";
import { COVERAGE_LABEL, coverageSections, type CoverageGroup } from "./coverageDigest";
import { SEVERITIES, SEVERITY_LABEL } from "./issueGroups";
import {
  configuredRuleIds,
  DEFAULT_CONFIG,
  isRuleLevel,
  partOverrides,
  projectRuleLevel,
  type ProjectConfig,
  type RuleLevel,
} from "./projectConfig";
import type { Report } from "./report";
import type { RuleInfo } from "./ruleCatalog";
import type { ProjectConfigControls } from "./useProjectConfig";
import styles from "./IssuesPanel.module.css";

const LEVEL_LABEL: Record<RuleLevel, string> = { default: "Default", off: "Off", ...SEVERITY_LABEL };
const LEVELS = [...SEVERITIES, "off"] as const;

/**
 * The effective level, plus "Reset to default" only when scorelint.json overrides the rule.
 * Without a rule catalog the inherited level is unknown, so it falls back to a plain "Default".
 */
function levelOptions(overridden: boolean, known: boolean) {
  const levels = LEVELS.map((value) => ({ value, label: LEVEL_LABEL[value] }));
  if (overridden) return [...levels, { value: "default", label: "Reset to default" }];
  return known ? levels : [{ value: "default", label: LEVEL_LABEL.default }, ...levels];
}

interface RuleCoverage {
  status: CoverageGroup;
  notes: string[];
}

interface MetaItem {
  text: string;
  title?: string;
}

/** Part overrides and anything short of a full check. The project-level override is the row's dot. */
function ruleMeta(
  ruleId: string,
  settings: ProjectConfig,
  info: RuleInfo | undefined,
  coverage: RuleCoverage | undefined,
): MetaItem[] {
  const items: MetaItem[] = [];
  const projectLevel = projectRuleLevel(settings, ruleId);
  const parts = info
    ? info.partOverrides.map(({ partId, level }) => `${partId}: ${LEVEL_LABEL[level]}`)
    : partOverrides(settings, ruleId);
  if (parts.length > 0) {
    items.push({
      text: parts.length === 1 ? "1 part override" : `${parts.length} part overrides`,
      title: parts.join(", "),
    });
  }
  const effective = info?.level ?? projectLevel;
  if (!coverage) {
    if (effective !== "off") items.push({ text: "Not run" });
  } else if (coverage.status !== "checked" && !(coverage.status === "disabled" && effective === "off")) {
    items.push({ text: COVERAGE_LABEL[coverage.status], title: coverage.notes.join("; ") || undefined });
  }
  return items;
}

function isOverridden(settings: ProjectConfig, ruleId: string, info: RuleInfo | undefined, ready: boolean): boolean {
  // The saved file is fresher than the catalog, which only updates after the next check.
  return ready || !info ? projectRuleLevel(settings, ruleId) !== "default" : info.levelSource === "config";
}

function RuleLevelControl({
  ruleId,
  config,
  info,
}: {
  ruleId: string;
  config?: ProjectConfigControls;
  info?: RuleInfo;
}) {
  const settings = config?.state.kind === "ready" ? config.state.config : DEFAULT_CONFIG;
  const projectLevel = projectRuleLevel(settings, ruleId);
  const overridden = isOverridden(settings, ruleId, info, config?.state.kind === "ready");
  const level = projectLevel !== "default" ? projectLevel : (info?.level ?? projectLevel);
  const dot = overridden && (
    <Tooltip content="Set in scorelint.json">
      <span className={styles.overrideDot} role="img" aria-label="Set in scorelint.json" />
    </Tooltip>
  );
  if (!config?.hasFolder || config.state.kind !== "ready") {
    return (
      <span className={styles.ruleLevel}>
        {dot}
        {LEVEL_LABEL[level]}
      </span>
    );
  }
  return (
    <span className={styles.ruleLevel}>
      {dot}
      <Select
        aria-label={`Level for ${ruleId}`}
        value={level}
        options={levelOptions(overridden, info !== undefined)}
        disabled={config.saving}
        fullWidth={false}
        onValueChange={(value) => {
          if (isRuleLevel(value) && value !== level) void config.changeLevel(ruleId, value);
        }}
      />
    </span>
  );
}

function RulesFooter({ config }: { config?: ProjectConfigControls }) {
  const file = !config?.hasFolder
    ? "Open the project folder to edit levels"
    : config.state.kind === "loading"
      ? "Reading scorelint.json"
      : config.state.kind === "ready" && config.state.config.source === null
        ? "No scorelint.json"
        : "scorelint.json";
  return (
    <div className={styles.rulesFooter}>
      <FileJson size={12} aria-hidden="true" />
      <span className={styles.rulesFile}>{file}</span>
      {config?.saving && <span role="status">Saving</span>}
      {config?.hasFolder && (
        <IconButton
          size="sm"
          tooltip="Reload scorelint.json"
          disabled={config.saving || config.state.kind === "loading"}
          onClick={config.reload}
        >
          <RotateCw size={13} />
        </IconButton>
      )}
    </div>
  );
}

/** Lists Scorelint's rules. Levels are saved to scorelint.json as soon as they change. */
export function RulesPanel({
  report,
  catalog,
  config,
}: {
  report?: Report;
  /** Rule descriptions and level sources, when the Scorelint package provides them. */
  catalog?: readonly RuleInfo[];
  config?: ProjectConfigControls;
}) {
  const settings = config?.state.kind === "ready" ? config.state.config : DEFAULT_CONFIG;
  const coverage = new Map<string, RuleCoverage>(
    report
      ? coverageSections(report).flatMap(({ status, rows }) =>
          rows.map(({ key, notes }) => [key, { status, notes }] as const),
        )
      : [],
  );
  const infos = new Map(catalog?.map((info) => [info.id, info]));
  const reported = report?.findings.map((finding) => finding.ruleId) ?? [];
  const rules = [...new Set([...infos.keys(), ...coverage.keys(), ...reported, ...configuredRuleIds(settings)])].sort();
  return (
    <div className={styles.panel}>
      {config?.state.kind === "error" && (
        <p className={styles.message} role="alert">
          {config.state.message}
        </p>
      )}
      {rules.length > 0 ? (
        <ul className={styles.rules} aria-label="Lint rules">
          {rules.map((ruleId) => {
            const info = infos.get(ruleId);
            const meta = ruleMeta(ruleId, settings, info, coverage.get(ruleId));
            return (
              <li key={ruleId} className={styles.rule}>
                <div className={styles.ruleText}>
                  <span className={styles.ruleId}>
                    {ruleId}
                    {info?.fixable && <Wrench className={styles.fixMark} size={11} role="img" aria-label="Fixable" />}
                  </span>
                  {info?.description && <span className={styles.ruleDescription}>{info.description}</span>}
                  {meta.length > 0 && (
                    <span className={styles.ruleMeta}>
                      {meta.map((item, index) => (
                        <span key={item.text}>
                          {index > 0 && " · "}
                          {item.title ? (
                            <Tooltip content={item.title}>
                              <span tabIndex={0}>{item.text}</span>
                            </Tooltip>
                          ) : (
                            item.text
                          )}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
                <RuleLevelControl ruleId={ruleId} config={config} info={info} />
              </li>
            );
          })}
        </ul>
      ) : (
        (config?.state.kind ?? "ready") === "ready" && <p className={styles.message}>No rules reported yet.</p>
      )}
      <RulesFooter config={config} />
    </div>
  );
}
