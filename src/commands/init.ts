import fs from 'node:fs';
import path from 'node:path';
import { syncExampleFile } from './sync.js';

export interface InitOptions {
  cwd: string;
  force?: boolean;
}

export interface InitResult {
  configCreated: boolean;
  configPath: string;
  exampleCreated: boolean;
  examplePath: string;
  discoveredVars: string[];
}

const STARTER_CONFIG = {
  exampleFile: '.env.example',
  envFiles: [],
  scanCode: true,
  strict: false,
  failOn: 'error',
  ignoreVars: [],
  rules: {},
  contracts: {},
};

export function initProject(options: InitOptions): InitResult {
  const cwd = path.resolve(options.cwd);
  const configPath = path.join(cwd, 'envpact.config.json');
  const examplePath = path.join(cwd, '.env.example');

  let configCreated = false;
  if (options.force || !fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, JSON.stringify(STARTER_CONFIG, null, 2) + '\n', 'utf8');
    configCreated = true;
  }

  let exampleCreated = false;
  let discoveredVars: string[] = [];
  if (options.force || !fs.existsSync(examplePath)) {
    const synced = syncExampleFile({ cwd, exampleFile: '.env.example', dryRun: false });
    exampleCreated = true;
    discoveredVars = synced.added;
  }

  return {
    configCreated,
    configPath: 'envpact.config.json',
    exampleCreated,
    examplePath: '.env.example',
    discoveredVars,
  };
}
