export type Severity = 'error' | 'warn' | 'info' | 'off';

export type RuleId =
  | 'EP001' // Undocumented env var used in code
  | 'EP002' // Unused env var declared in contract/.env.example
  | 'EP003' // Required env var missing or empty in target .env
  | 'EP004' // Extra env var in target .env not declared in contract
  | 'EP005' // Type or constraint validation mismatch in target .env
  | 'EP006' // Real secret detected in .env.example / template file
  | 'EP007' // Placeholder value left in active target .env
  | 'EP008' // Duplicate key in same .env file
  | 'EP009' // Non-standard env variable key naming
  | 'EP010'; // Sensitive secret-like variable exposed via client/public prefix

export type EnvValueType =
  | 'string'
  | 'number'
  | 'integer'
  | 'port'
  | 'boolean'
  | 'url'
  | 'email'
  | 'json'
  | 'secret'
  | 'enum'
  | 'regex';

export interface EnvAnnotation {
  type?: EnvValueType;
  enumValues?: string[];
  regexPattern?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  defaultValue?: string;
  description?: string;
  deprecated?: string;
  allowPublic?: boolean;
}

export interface EnvEntry {
  key: string;
  value: string;
  rawLine: string;
  line: number;
  column: number;
  quoted: 'single' | 'double' | 'backtick' | 'none';
  hasExport: boolean;
  comment?: string;
  annotation: EnvAnnotation;
}

export interface DuplicateKeyOccurrence {
  key: string;
  firstLine: number;
  duplicateLine: number;
}

export interface ParsedEnvFile {
  filePath: string;
  entries: EnvEntry[];
  byKey: Map<string, EnvEntry>;
  duplicates: DuplicateKeyOccurrence[];
}

export type SourceLanguage =
  | 'javascript'
  | 'typescript'
  | 'python'
  | 'go'
  | 'docker'
  | 'compose'
  | 'shell';

export interface CodeReference {
  key: string;
  file: string;
  line: number;
  column: number;
  language: SourceLanguage;
  hasFallback: boolean;
  expression: string;
}

export interface ScanResult {
  filesScanned: number;
  references: CodeReference[];
  byKey: Map<string, CodeReference[]>;
}

export interface DiagnosticLocation {
  file: string;
  line?: number;
  column?: number;
}

export interface Diagnostic {
  ruleId: RuleId;
  ruleName: string;
  severity: Exclude<Severity, 'off'>;
  message: string;
  variable?: string;
  location?: DiagnosticLocation;
  suggestion?: string;
  fingerprint?: string;
}

export interface EnvContractOverride {
  type?: EnvValueType;
  enumValues?: string[];
  regexPattern?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  description?: string;
  allowPublic?: boolean;
}

export interface EnvpactConfig {
  exampleFile: string;
  envFiles: string[];
  scanCode: boolean;
  ignoreDirs: string[];
  ignoreFiles: string[];
  ignoreVars: string[];
  publicPrefixes: string[];
  rules: Partial<Record<RuleId, Severity>>;
  contracts: Record<string, EnvContractOverride>;
  strict: boolean;
  failOn: 'error' | 'warn';
}

export interface CheckOptions {
  cwd: string;
  configPath?: string;
  exampleFile?: string;
  envFiles?: string[];
  scanCode?: boolean;
  strict?: boolean;
  failOn?: 'error' | 'warn';
}

export interface CheckSummary {
  errors: number;
  warnings: number;
  infos: number;
  filesScanned: number;
  codeVarsCount: number;
  contractVarsCount: number;
  envFilesChecked: string[];
  passed: boolean;
}

export interface CheckResult {
  cwd: string;
  exampleFile: string | null;
  envFiles: string[];
  diagnostics: Diagnostic[];
  summary: CheckSummary;
  codeScan: ScanResult | null;
  exampleParsed: ParsedEnvFile | null;
}

export type ReportFormat = 'pretty' | 'json' | 'github' | 'sarif' | 'markdown';
