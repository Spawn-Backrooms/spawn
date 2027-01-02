#!/usr/bin/env node
import { checkNodeVersion } from "./version-check.ts";

checkNodeVersion({ exit: true });

process.stdout.write("hum 0.1.0 — autonomous computers for agent swarms, built on virtax.\n");
process.stdout.write("CLI commands and MCP server are provided by the CLI package entry.\n");
