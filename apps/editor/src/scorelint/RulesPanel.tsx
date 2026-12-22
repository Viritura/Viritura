import { Button, Select } from "@viritura/ui";
import { COVERAGE_LABEL, coverageSections } from "./coverageDigest";
import { SEVERITIES, SEVERITY_LABEL } from "./issueGroups";
import { configuredRuleIds, DEFAULT_CONFIG, isRuleLevel, projectRuleLevel, type RuleLevel } from "./projectConfig";
import type { Report } from "./report";
import type { ProjectConfigControls } from "./useProjectConfig";
import styles from "./IssuesPanel.module.css";

const LEVEL_LABEL: Record<RuleLevel, string> = { default: "Inherited", off: "Off", ...SEVERITY_LABEL };
const LEVEL_OPTIONS = (["default", ...SEVERITIES, "off"] as const).map((value) => ({
  value,
  label: LEVEL_LABEL[value],
}));

export function RuleLevelSelect({ ruleId, config }: { ruleId: string; config: ProjectConfigControls }) {
  if (config.state.kind !== "ready") return null;
  const level = projectRuleLevel(config.state.config, ruleId);
  if (!config.hasFolder) return <span>Project level: {LEVEL_LABEL[level]}</span>;
  return (
    <Select
      aria-label={`Project level for ${ruleId}`}
      value={level}
      options={LEVEL_OPTIONS}
      disabled={config.saving}
      fullWidth={false}
      onValueChange={(value) => {
        if (isRuleLevel(value) && value !== level) void config.changeLevel(ruleId, value);
      }}
    />
  );
}

/** Lists the rules Scorelint ran. Levels are editable only with a project folder open. */
export function RulesPanel({ report, config }: { report?: Report; config?: ProjectConfigControls }) {
  const settings = config?.state.kind === "ready" ? config.state.config : DEFAULT_CONFIG;
  const editable = Boolean(config?.hasFolder);
  const coverage = new Map(
    report && coverageSections(report).flatMap(({ status, rows }) => rows.map(({ key }) => [key, status] as const)),
  );
  const findings = Map.groupBy(report?.findings ?? [], (finding) => finding.ruleId);
  const rules = [...new Set([...coverage.keys(), ...findings.keys(), ...configuredRuleIds(settings)])].sort();
  return (
    <>
      <div className={styles.filters}>
        <span>Project rule levels</span>
        {config?.hasFolder && (
          <Button size="xs" disabled={config.saving || config.state.kind === "loading"} onClick={config.reload}>
            Reload scorelint.json
          </Button>
        )}
      </div>
      {config?.state.kind === "error" && (
        <p className={styles.message} role="alert">
          {config.state.message}
        </p>
      )}
      {config?.state.kind === "loading" && (
        <p className={styles.message} role="status">
          Reading scorelint.json
        </p>
      )}
      {config?.saving && (
        <p className={styles.message} role="status">
          Saving scorelint.json
        </p>
      )}
      <p className={styles.message}>
        {editable
          ? "Change a level in scorelint.json, or choose Inherited to remove your project override. Part settings can override the project level."
          : "These are the levels from the last check. To change them, open the score's project folder with File > Open Project Folder (Ctrl+O)."}
      </p>
      {rules.length > 0 ? (
        <ul className={styles.rules} aria-label="Scorelint rules">
          {rules.map((ruleId) => {
            const status = coverage.get(ruleId);
            const observed = new Set(findings.get(ruleId)?.map((finding) => finding.severity));
            const severities = SEVERITIES.filter((level) => observed.has(level)).map((level) => SEVERITY_LABEL[level]);
            return (
              <li key={ruleId} className={styles.rule}>
                <span className={styles.ruleId}>{ruleId}</span>
                <span className={styles.muted}>
                  {status ? COVERAGE_LABEL[status] : "No coverage reported"}
                  {severities.length > 0 && ` · Reported: ${severities.join(", ")}`}
                </span>
                {editable && config && <RuleLevelSelect ruleId={ruleId} config={config} />}
              </li>
            );
          })}
        </ul>
      ) : (
        (config?.state.kind ?? "ready") === "ready" && <p className={styles.message}>No rules reported yet.</p>
      )}
    </>
  );
}
