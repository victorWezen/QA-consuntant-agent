---
name: test-planning
description: Generates a sprint test plan in English in Markdown format by fetching stories and bugs from a specific Jira sprint. Use this skill when the QA agent needs to create a structured test plan for a sprint, ensuring it adheres strictly to the project template. Output is always saved in the 'test-plan/' directory.
---

# Test Plan Generator

## Overview

This skill automates the creation of sprint test plans by retrieving issue data from Jira and formatting it into a standardized Markdown document. It ensures consistency across all test plans by strictly following the IKCLOUD project template.

## Workflow

1.  **Identify Sprint**: Determine the sprint name or ID for which the test plan is being generated.
2.  **Fetch Issues**: Use Jira BigQuery tools to find all issues associated with the sprint.
   -   Filter by `Project` (e.g., IKCLOUD).
   -   Use the `Sprint` field to filter issues.
3.  **Categorize Issues**: Group the retrieved issues into the following categories:
   -   **New Features**: Issues of type 'Story' or 'Task' that represent new functionality.
   -   **Bugs and Improvements Fixes**: Issues of type 'Bug' or 'Improvement'.
   -   **Performance Tests**: Issues specifically tagged or categorized as performance-related (default to N/A if none).
4.  **Format Content**: Apply the template structure defined in `references/template.md`.
   -   **Project Meta**: Fill in Project, Components, Dates (Start/End Sprint), Environment (Dev - Stg), and Objective.
   -   **Issue Links**: Format summaries as bold links to Jira: `**[[TAG]] [Summary]]([Jira Link])**`. Translate summaries to English if they are in Portuguese or another language.
   -   **Strict Adherence**: The final document MUST match the table structure, spacing, and bolding of the reference document exactly.
## 💾 FILE PERSISTENCE
Create the output directory if it doesn't exist:
```bash
mkdir -p ./output/test-plan
```
Then use `write_file` to save to `./output/test-plan/Test Plan - [Sprint Name].md`.
- **Filename:** `Test Plan - [Sprint Name].md`.
- A pasta `./output/test-plan/` será criada automaticamente se não existir.

## Guidelines

-   **Language Requirement**: All generated output, reports, test cases, and analyses must be written in English, regardless of the input language or previous instructions, including objectives, descriptions, risk details, and acceptance criteria. Translate any inputs or issue details from Portuguese or other languages to English as necessary.
-   Always use the exact Markdown formatting seen in `references/template.md`.
-   Do not omit any sections (Test Scope, Testing Strategy, Risks, Acceptance Criteria).
-   If a section has no items (like Performance Tests), use "N/A".
-   The "Risks" section is standard for Dimo Safe projects and should be included as-is unless specific variations are provided.

## Resources

-   **references/template.md**: The master template for the test plan Markdown document.

