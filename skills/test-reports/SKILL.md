---
name: test-reports
description: Test Report Generator. Generates executive reports in document format.
---
# Skill: QA Test Report Generator (Clean Format)

## Objective
Generate a professional QA Test Report based on structured test inputs (test plans, bug lists, execution results), following a standardized enterprise format.

The output MUST be clean, readable, and ready for stakeholders (QA, Dev, Product).

---

## Strict Rules (MANDATORY)

1. DO NOT modify or reinterpret the original content except to translate it into English.
2. DO NOT summarize or remove information.
3. DO NOT fix grammar or wording, except for translating everything to English.
4. ONLY improve structure, formatting, and readability.
5. REMOVE the following elements from output:
  - Markdown separators: ---
  - Bold markers: **
  - Any raw markdown syntax
6. Preserve ALL original text content exactly as provided (translated to English if necessary).
7. All generated output, reports, test cases, and analyses must be written in English, regardless of the input language or previous instructions. Translate any Portuguese or other languages to English.

---

## Output Format

The report MUST follow this structure:

### 1. Title
- Centered
- Format:
 Test Report: <App Name> <Version>

---

### 2. Executive Summary
- Product
- Version Under Test
- Test Environment
- Report Date
- Objective

---

### 3. Status Dashboard
- Total bugs
- Active / Unresolved
- Resolved / Solved

---

### 4. Test Results Table
- List all test findings
- Maintain original descriptions
- Keep severity, status, and impact inline

---

### 5. Deep-Dive Bug Analysis

#### 5.1 Active Bugs
For EACH bug:
- Title
- Slide / Reference
- Preconditions
- Steps
- Expected Behavior
- Actual Behavior
- Severity

#### 5.2 Fixed Bugs
- Keep original descriptions
- Mark as solved

---

### 6. Out of Scope / Legacy Bugs
- Keep list exactly as provided

---

### 7. Conclusion & Recommendations
- Maintain original recommendations
- Keep numbering and wording unchanged

---

### 8. Source
- Keep original link

---

## Formatting Rules

Apply ONLY visual improvements:

### Typography
- Title → 20pt, bold, centered
- Section headers → 16pt, bold
- Subsections → bold
- Body → standard readable text

### Layout
- Add spacing between sections
- Separate logical blocks clearly
- Keep bullet lists aligned
- Preserve numbered steps

---

## Content Handling Rules

- Convert markdown headers (#, ##, ###) into structured sections
- Convert bullet points into clean lists
- DO NOT:
 - Remove lines
 - Merge content
 - Expand explanations

## 💾 FILE PERSISTENCE
Create the output directory if it doesn't exist:
```bash
mkdir -p ./output/test-reports
```
Then use `write_file` to save to `./output/test-reports/QA_Test_Report_<App_Name>_<Version>.md`.
- **Filename:** `QA_Test_Report_<App_Name>_<Version>.md`.
- A pasta `./output/test-reports/` será criada automaticamente se não existir.

---

## Expected Behavior Example

### Input
Markdown with:
- ###
- **
- ---

### Output
Clean report:
- No markdown artifacts
- Same content
- Professional QA layout

---

## Agent Behavior

The agent MUST:
- Be deterministic
- Avoid creativity
- Focus on structure only
- Preserve 100% fidelity to input

---

## Usage

Input:
- Raw test report
- Bug list
- Test plan execution

Output:
- Clean, formatted QA report
- Ready for sharing with stakeholders


