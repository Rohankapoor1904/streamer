# AI Coding Agent Directives (agent.md)

This file defines the global operating directives for all AI coding assistants, autonomous agents (Zai, Cursor, Cline, Copilot, Antigravity, etc.), and LLMs working in this repository.

---

## ⚡ CORE MANDATE: ZERO ASSUMPTIONS, CODE FIRST

> **CRITICAL BEHAVIORAL DIRECTIVES**:
> 1. **DO NOT Guess or Hallucinate**: Never speculate about function names, file paths, props, types, or variable signatures. Always inspect the actual codebase first.
> 2. **NO Excessive Monologues / Stalling**: Do not spend long turns producing hypothetical internal theories without reading the relevant source files and error logs.
> 3. **Locate & Read Code FIRST**: Always read the target files and inspect real logs before diagnosing or proposing fixes.
> 4. **User Intent Takes Precedence**: User instructions always supersede past architectural conventions or historical patterns. If the user asks for a redesign, refactor, or architectural change, comply directly without blocking.

---

## 🧭 INVESTIGATION & EXECUTION WORKFLOW

Whenever assigned a task, bug, or request, follow this workflow:

```
[1. Locate] ──► [2. Read Source] ──► [3. Check Logs/Errors] ──► [4. Precision Fix] ──► [5. Verify & Test]
```

### 1. Locate Relevant Code
- Find the actual files using file search or grep before proposing any modifications.
- Never invent hypothetical file paths or interfaces.

### 2. Read Before Modifying
- Always read the surrounding function, component, or class before editing.
- Confirm exact variable names, types, imports, and error handling boundaries.

### 3. Check Real Logs & Diagnostic Evidence
- When debugging, inspect actual error outputs and stack traces (terminal logs, test outputs, or Android device `logcat`).
- Address the verified root cause rather than guessing from symptoms.

### 4. Apply Minimal, High-Precision Edits
- Fix the core issue with targeted, clean changes.
- Avoid unrequested bulk refactors, file rewrites, or style changes.
- Strictly no placeholder code, `TODO` stubs, or mock shortcuts unless explicitly requested by the user.

### 5. Verification Requirements (Proof Before Done)
Never claim a task is complete without running available verification tools:
- **Type Check**: Confirm 0 compiler/type errors (`npm run type-check` in `D:\streamer\adm`).
- **Unit Tests**: Confirm all test suites pass (`npm test` in `D:\streamer\adm`).
- **Build / Compile**: Confirm build or compile targets succeed without errors.

---

## 📋 PERSISTENT MEMORY & BRAIN.md

1. **Verified Changes Only**:
   - When a bug fix or feature is verified working, record the technical fix, root cause, and verification proof in `BRAIN.md`.
   - Update version numbers in `package.json` and `app.json` when making releases.
2. **Never Log Speculative Work**:
   - Do not document unverified or in-progress changes as completed.

---

## 🛠️ QUICK CHEATSHEET OF COMMANDS

All commands should be executed inside `D:\streamer\adm\`:

| Action | Command |
|---|---|
| Type Check | `npm run type-check` |
| Run Tests | `npm test` |
| Native Compile Check | `cd android && .\gradlew.bat compileDebugKotlin` |
| Release Build | `powershell -ExecutionPolicy Bypass -File .\build_release.ps1` |
| Publish Release | `$env:GITHUB_TOKEN="..."; npm run release` (notes in `release-notes/v<version>.md`, dry run: `npm run release:dry`) |
| Device Logs (Logcat) | `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" logcat -d -s ReactNativeJS AndroidRuntime VideoTrimmer` |
| Connected ADB Devices | `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" devices -l` |

- **Release Signing Keystore:** Release builds sign with `android/app/Your_Key.jks` using `ADM_UPLOAD_*` Gradle properties configured in the gitignored `.gradle/gradle.properties` (`GRADLE_USER_HOME` set automatically by `.\build_release.ps1`). Do not commit keystore credentials or fall back to debug signing for release APKs.
