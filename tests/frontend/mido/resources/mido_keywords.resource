*** Settings ***
Documentation     Reusable domain keywords for the MIDO task board sanity suite.
...               Covers browser lifecycle, per-test isolation, task CRUD, stage transitions,
...               the Options modal, TXT import and TXT export/download.
Library           Browser
Library           Collections
Library           OperatingSystem
Library           String
Resource          mido_locators.resource


*** Keywords ***
# ---------------------------------------------------------------------------
# Lifecycle and isolation
# ---------------------------------------------------------------------------
Open Mido Browser
    [Documentation]    Suite setup: launches the browser once for the whole suite.
    New Browser    ${BROWSER}    headless=${HEADLESS}
    Set Browser Timeout    ${TIMEOUT}

Prepare Clean Board
    [Documentation]    Test setup: fresh context (clean localStorage) plus board load and reset.
    New Context    viewport=${VIEWPORT}    acceptDownloads=True    locale=${LOCALE}
    New Page    ${BASE_URL}
    Wait For Load State    domcontentloaded    timeout=${TIMEOUT}
    Reset Board State

Reset Board State
    [Documentation]    Removes the persisted tasks and reloads the board to a known empty state.
    LocalStorage Remove Item    ${STORAGE_KEY}
    Reload
    Wait Until Board Is Ready
    No Tasks Should Be Rendered

Wait Until Board Is Ready
    [Documentation]    Waits for the board shell, the entry controls and Svelte hydration.
    Wait For Elements State    ${BOARD_SELECTOR}    visible    timeout=${TIMEOUT}
    Wait For Elements State    ${TASK_INPUT_SELECTOR}    visible    timeout=${TIMEOUT}
    Wait For Elements State    ${CATEGORY_SELECT_SELECTOR}    visible    timeout=${TIMEOUT}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    visible    timeout=${TIMEOUT}
    Wait For Elements State    ${OPTIONS_BUTTON_SELECTOR}    visible    timeout=${TIMEOUT}
    Get Element Count    ${LANE_SELECTOR}    ==    4
    # The application writes the storage key from a mount effect, which is a
    # reliable marker that Svelte hydration finished and handlers are attached.
    Wait For Function    () => localStorage.getItem('${STORAGE_KEY}') !== null    timeout=${TIMEOUT}

No Tasks Should Be Rendered
    Get Element Count    ${TASK_TITLES_SELECTOR}    ==    0

# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------
Normalize Text
    [Documentation]    Collapses runs of whitespace (newlines, tabs) into single spaces and trims.
    [Arguments]    ${text}
    ${collapsed}=    Replace String Using Regexp    ${text}    \\s+    ${SPACE}
    ${normalized}=    Strip String    ${collapsed}
    RETURN    ${normalized}

# ---------------------------------------------------------------------------
# Board and counter assertions
# ---------------------------------------------------------------------------
Lane Count Should Be
    [Documentation]    Asserts the normalized lane counter text, e.g. "1 tarefa" or "4 tarefas".
    ...    The counter is rendered with CSS text-transform uppercase, so the comparison is
    ...    case-insensitive by design (the DOM content keeps the lowercase PT-BR copy).
    [Arguments]    ${lane_name}    ${expected_count}
    ${lane}=    Lane Locator    ${lane_name}
    ${raw}=    Get Text    ${lane} >> ${LANE_COUNT_SELECTOR}
    ${normalized}=    Normalize Text    ${raw}
    ${lower}=    Convert To Lower Case    ${normalized}
    Should Match Regexp    ${lower}    (?s)^\\s*${expected_count}\\s+tarefa(s)?\\s*$

All Lane Counts Should Be
    [Documentation]    Asserts the counter of every lane.
    [Arguments]    ${expected_count}
    FOR    ${lane}    IN    @{LANES}
        Lane Count Should Be    ${lane}    ${expected_count}
    END

All Lane Counts Should Be Zero
    All Lane Counts Should Be    0

# ---------------------------------------------------------------------------
# Task creation
# ---------------------------------------------------------------------------
Fill Task Form
    [Documentation]    Types the title and selects the category without submitting.
    [Arguments]    ${title}    ${category}
    Fill Text    ${TASK_INPUT_SELECTOR}    ${title}
    Select Options By    ${CATEGORY_SELECT_SELECTOR}    label    ${category}

Submit Task Form
    [Documentation]    Submits the add-task form once the submit button is enabled.
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    enabled    timeout=${TIMEOUT}
    Click    ${ADD_BUTTON_SELECTOR}

Add Task
    [Documentation]    Creates a task through the UI and asserts it lands in the first stage.
    [Arguments]    ${title}    ${category}
    Fill Task Form    ${title}    ${category}
    Submit Task Form
    Task Should Be In Cell    ${title}    ${category}    ${STAGE_TODO}

# ---------------------------------------------------------------------------
# Task assertions and movement
# ---------------------------------------------------------------------------
Task Should Be In Cell
    [Documentation]    Asserts that the task card is rendered inside the given lane and stage.
    [Arguments]    ${title}    ${lane_name}    ${stage_name}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    ${task}=    Task Locator    ${cell}    ${title}
    Wait For Elements State    ${task}    visible    timeout=${TIMEOUT}

Task Should Not Be In Cell
    [Documentation]    Asserts that no task card with the title exists in the given lane and stage.
    [Arguments]    ${title}    ${lane_name}    ${stage_name}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    ${task}=    Task Locator    ${cell}    ${title}
    Get Element Count    ${task}    ==    0

Task Should Not Exist
    [Documentation]    Asserts that no task card with the title exists anywhere on the board.
    [Arguments]    ${title}
    ${task}=    Task Locator Anywhere    ${title}
    Get Element Count    ${task}    ==    0

Task Count Should Be
    [Documentation]    Asserts the total number of task cards rendered on the board.
    [Arguments]    ${expected_count}
    Get Element Count    ${TASK_TITLES_SELECTOR}    ==    ${expected_count}

Cell Should Be Empty
    [Documentation]    Asserts that the given lane and stage cell renders no card.
    [Arguments]    ${lane_name}    ${stage_name}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    Get Element Count    ${cell} >> css=li    ==    0

Move Task Forward
    [Documentation]    Clicks the forward arrow of the given task card.
    [Arguments]    ${title}    ${lane_name}    ${stage_name}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    ${task}=    Task Locator    ${cell}    ${title}
    ${arrow}=    Set Variable    ${task} >> ${FORWARD_ARROW_SELECTOR}
    Wait For Elements State    ${arrow}    visible    timeout=${TIMEOUT}
    Click    ${arrow}

Move Task Backward
    [Documentation]    Clicks the backward arrow of the given task card.
    [Arguments]    ${title}    ${lane_name}    ${stage_name}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    ${task}=    Task Locator    ${cell}    ${title}
    ${arrow}=    Set Variable    ${task} >> ${BACKWARD_ARROW_SELECTOR}
    Wait For Elements State    ${arrow}    visible    timeout=${TIMEOUT}
    Click    ${arrow}

Move Task To Next Stage
    [Documentation]    Moves a task one stage forward and asserts source and destination cells.
    [Arguments]    ${title}    ${lane_name}    ${from_stage}    ${to_stage}
    Move Task Forward    ${title}    ${lane_name}    ${from_stage}
    Task Should Be In Cell    ${title}    ${lane_name}    ${to_stage}
    Cell Should Be Empty    ${lane_name}    ${from_stage}

Move Task To Previous Stage
    [Documentation]    Moves a task one stage backward and asserts source and destination cells.
    [Arguments]    ${title}    ${lane_name}    ${from_stage}    ${to_stage}
    Move Task Backward    ${title}    ${lane_name}    ${from_stage}
    Task Should Be In Cell    ${title}    ${lane_name}    ${to_stage}
    Cell Should Be Empty    ${lane_name}    ${from_stage}

Task Action Should Be Available
    [Documentation]    Asserts that a given task action button is rendered inside the card.
    [Arguments]    ${title}    ${lane_name}    ${stage_name}    ${action}=${FORWARD_ARROW_SELECTOR}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    ${task}=    Task Locator    ${cell}    ${title}
    Wait For Elements State    ${task} >> ${action}    visible    timeout=${TIMEOUT}

Task Action Should Not Be Available
    [Documentation]    Asserts that a given task action button is not rendered inside the card.
    [Arguments]    ${title}    ${lane_name}    ${stage_name}    ${action}=${FORWARD_ARROW_SELECTOR}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    ${task}=    Task Locator    ${cell}    ${title}
    Get Element Count    ${task} >> ${action}    ==    0

Delete Task
    [Documentation]    Deletes a task through its danger button and waits until the card is detached.
    [Arguments]    ${title}    ${lane_name}    ${stage_name}
    ${cell}=    Cell Locator    ${lane_name}    ${stage_name}
    ${task}=    Task Locator    ${cell}    ${title}
    Click    ${task} >> ${DELETE_BUTTON_SELECTOR}
    Wait For Elements State    ${task}    detached    timeout=${TIMEOUT}

# ---------------------------------------------------------------------------
# Options modal
# ---------------------------------------------------------------------------
Options Modal Should Be Open
    Wait For Elements State    ${DIALOG_SELECTOR}    visible    timeout=${TIMEOUT}
    Get Text    ${MODAL_TITLE_SELECTOR}    ==    ${MODAL_TITLE_TEXT}

Options Modal Should Be Closed
    Wait For Elements State    ${DIALOG_SELECTOR}    detached    timeout=${TIMEOUT}

Open Options Modal
    Click    ${OPTIONS_BUTTON_SELECTOR}
    Options Modal Should Be Open

Close Options Modal With Button
    Click    ${CLOSE_BUTTON_SELECTOR}
    Options Modal Should Be Closed

Close Options Modal With Escape
    Keyboard Key    press    Escape
    Options Modal Should Be Closed

# ---------------------------------------------------------------------------
# Feedback messages
# ---------------------------------------------------------------------------
Feedback Message Should Be
    [Documentation]    Asserts the visible feedback text; type is either "ok" or "error".
    [Arguments]    ${expected_text}    ${type}=ok
    IF    '${type}' == 'error'
        ${selector}=    Set Variable    ${FEEDBACK_ERROR_SELECTOR}
    ELSE
        ${selector}=    Set Variable    ${FEEDBACK_OK_SELECTOR}
    END
    Wait For Elements State    ${selector}    visible    timeout=${TIMEOUT}
    ${raw}=    Get Text    ${selector}
    ${actual}=    Normalize Text    ${raw}
    ${expected}=    Normalize Text    ${expected_text}
    Should Be Equal    ${actual}    ${expected}

No Feedback Message Should Be Shown
    Get Element Count    ${FEEDBACK_ANY_SELECTOR}    ==    0

# ---------------------------------------------------------------------------
# TXT import
# ---------------------------------------------------------------------------
Open Import File Picker
    [Documentation]    Opens the Options modal and triggers the upload flow via "Enviar anexo".
    [Arguments]    ${file_path}
    Open Options Modal
    ${promise}=    Promise To Upload File    ${file_path}
    Click    ${UPLOAD_ACTION_SELECTOR}
    Wait For    ${promise}
    Options Modal Should Be Closed

Import File By Selector
    [Documentation]    Sets the file directly on the hidden input (bypasses the picker filter).
    [Arguments]    ${file_path}
    Open Options Modal
    Upload File By Selector    ${FILE_INPUT_SELECTOR}    ${file_path}
    Options Modal Should Be Closed

# ---------------------------------------------------------------------------
# TXT export / template download
# ---------------------------------------------------------------------------
Export Tasks As Txt
    [Documentation]    Exports the board through the Options modal and saves tarefas.txt.
    [Arguments]    ${filename}=${EXPORT_FILENAME}
    ${download_dir}=    Set Variable    ${OUTPUT DIR}${/}downloads
    Create Directory    ${download_dir}
    ${path}=    Join Path    ${download_dir}    ${filename}
    Open Options Modal
    ${promise}=    Promise To Wait For Download    saveAs=${path}
    Click    ${EXPORT_ACTION_SELECTOR}
    ${download}=    Wait For    ${promise}
    Options Modal Should Be Closed
    Should Be Equal    ${download.suggestedFilename}    ${EXPORT_FILENAME}
    File Should Exist    ${path}
    RETURN    ${path}

Download Template Txt
    [Documentation]    Downloads the page-level template link and saves template-tarefas.txt.
    ${download_dir}=    Set Variable    ${OUTPUT DIR}${/}downloads
    Create Directory    ${download_dir}
    ${path}=    Join Path    ${download_dir}    ${TEMPLATE_FILENAME}
    ${promise}=    Promise To Wait For Download    saveAs=${path}
    Click    ${TEMPLATE_LINK_SELECTOR}
    ${download}=    Wait For    ${promise}
    Should Be Equal    ${download.suggestedFilename}    ${TEMPLATE_FILENAME}
    File Should Exist    ${path}
    RETURN    ${path}

Read Non Empty Lines
    [Documentation]    Reads a UTF-8 text file and returns its trimmed non-empty lines.
    [Arguments]    ${path}
    ${content}=    Get File    ${path}    encoding=UTF-8
    ${lines}=    Split To Lines    ${content}
    ${result}=    Create List
    FOR    ${line}    IN    @{lines}
        ${trimmed}=    Strip String    ${line}
        IF    $trimmed
            Append To List    ${result}    ${trimmed}
        END
    END
    RETURN    ${result}

# ---------------------------------------------------------------------------
# Test data files
# ---------------------------------------------------------------------------
Create Test Data File
    [Documentation]    Writes a UTF-8 fixture file under the run's tmp directory.
    [Arguments]    ${filename}    ${content}
    ${tmp_dir}=    Set Variable    ${OUTPUT DIR}${/}tmp
    Create Directory    ${tmp_dir}
    ${path}=    Join Path    ${tmp_dir}    ${filename}
    Create File    ${path}    ${content}    encoding=UTF-8
    RETURN    ${path}

# ---------------------------------------------------------------------------
# localStorage assertions
# ---------------------------------------------------------------------------
Get Stored Tasks
    [Documentation]    Returns the parsed todo-tasks array from localStorage (empty list if absent).
    ${tasks}=    Evaluate JavaScript    ${None}    () => { const raw = window.localStorage.getItem('${STORAGE_KEY}'); return raw ? JSON.parse(raw) : []; }
    RETURN    ${tasks}

Stored Task Count Should Be
    [Documentation]    Asserts the number of persisted task objects.
    [Arguments]    ${expected_count}
    ${tasks}=    Get Stored Tasks
    Length Should Be    ${tasks}    ${expected_count}

Stored Task Should Match
    [Documentation]    Asserts that exactly one persisted task matches title, status and category.
    [Arguments]    ${title}    ${status}    ${category}
    ${tasks}=    Get Stored Tasks
    ${matches}=    Create List
    FOR    ${task}    IN    @{tasks}
        ${task_title}=    Get From Dictionary    ${task}    title
        IF    '${task_title}' == '${title}'
            Append To List    ${matches}    ${task}
        END
    END
    ${count}=    Get Length    ${matches}
    Should Be Equal As Integers    ${count}    1    Expected exactly one stored task titled '${title}'
    ${task}=    Get From List    ${matches}    0
    ${task_id}=    Get From Dictionary    ${task}    id
    ${stored_status}=    Get From Dictionary    ${task}    status
    ${stored_category}=    Get From Dictionary    ${task}    category
    Should Not Be Empty    ${task_id}    Stored task '${title}' has no id
    Should Be Equal    ${stored_status}    ${status}    Wrong status for stored task '${title}'
    Should Be Equal    ${stored_category}    ${category}    Wrong category for stored task '${title}'

Stored Task Should Not Exist
    [Documentation]    Asserts that no persisted task object carries the given title.
    [Arguments]    ${title}
    ${tasks}=    Get Stored Tasks
    ${titles}=    Create List
    FOR    ${task}    IN    @{tasks}
        ${task_title}=    Get From Dictionary    ${task}    title
        Append To List    ${titles}    ${task_title}
    END
    Should Not Contain    ${titles}    ${title}
