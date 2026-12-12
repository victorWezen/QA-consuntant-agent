*** Settings ***
Documentation     Sanity suite for the MIDO task board (Momentum), cases S-01..S-12.
...               Target: https://emiliandro.github.io/mido-lista-de-tarefas/
...               Browser: Chromium (headless) driven by BrowserLibrary (Playwright).
...               Every test runs in a fresh context, so localStorage starts clean; scenarios
...               that verify persistence reload the page inside the same context.
...               Test case and keyword names are in English; UI strings stay in PT-BR.
Library           Browser
Library           Collections
Library           OperatingSystem
Library           String
Resource          resources/mido_keywords.resource
Variables         variables/mido_variables.py

Suite Setup       Open Mido Browser
Suite Teardown    Close Browser
Test Setup        Prepare Clean Board
Test Teardown     Close Context
Default Tags      sanity


*** Test Cases ***
S-01 Board Loads With Four Lanes And Three Stages
    [Documentation]    The board renders four category lanes with three stage cells each, zeroed
    ...    counters, no task cards and the main entry controls.
    [Tags]    smoke    ui
    Get Title    ==    ${PAGE_TITLE}
    Wait For Elements State    ${BOARD_SELECTOR}    visible    timeout=${TIMEOUT}
    ${lane_names}=    Get Text    ${LANE_NAMES_SELECTOR}    text_type=allInnerTexts
    Should Be Equal    ${lane_names}    ${LANES}
    Get Element Count    ${LANE_SELECTOR}    ==    4
    FOR    ${lane}    IN    @{LANES}
        ${lane_locator}=    Lane Locator    ${lane}
        Wait For Elements State    ${lane_locator}    visible    timeout=${TIMEOUT}
        Get Attribute    ${lane_locator}    aria-label    ==    ${lane}
        Get Element Count    ${lane_locator} >> ${CELL_SELECTOR}    ==    3
        FOR    ${stage}    IN    @{STAGES}
            ${cell}=    Cell Locator    ${lane}    ${stage}
            Wait For Elements State    ${cell}    visible    timeout=${TIMEOUT}
            Get Attribute    ${cell}    aria-label    ==    ${lane} — ${stage}
            Cell Should Be Empty    ${lane}    ${stage}
        END
        Lane Count Should Be    ${lane}    0
    END
    No Tasks Should Be Rendered
    Get Property    ${TASK_INPUT_SELECTOR}    value    ==    ${EMPTY}
    Get Property    ${CATEGORY_SELECT_SELECTOR}    value    ==    ${EMPTY}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    disabled
    Get Text    ${ADD_BUTTON_SELECTOR}    ==    ${ADD_BUTTON_TEXT}
    Wait For Elements State    ${OPTIONS_BUTTON_SELECTOR}    visible
    Get Attribute    ${OPTIONS_BUTTON_SELECTOR}    aria-haspopup    ==    dialog
    Get Attribute    ${OPTIONS_BUTTON_SELECTOR}    aria-expanded    ==    false
    Wait For Elements State    ${TEMPLATE_LINK_SELECTOR}    visible
    Get Attribute    ${TEMPLATE_LINK_SELECTOR}    download    ==    ${TEMPLATE_FILENAME}
    Get Attribute    ${TEMPLATE_LINK_SELECTOR}    href    *=    ${TEMPLATE_FILENAME}
    ${page_errors}=    Get Page Errors    full=True
    Length Should Be    ${page_errors}    0    Uncaught page errors were reported during board load

S-02 Add Valid Task Creates Card In Todo
    [Documentation]    A valid title plus selected category enables the submit button, creates one
    ...    card in "A fazer", resets the form and increments the lane counter.
    [Tags]    smoke    functional
    Fill Task Form    ${TASK_TEAM_MEETING}    ${LANE_EVENT}
    Get Property    ${TASK_INPUT_SELECTOR}    value    ==    ${TASK_TEAM_MEETING}
    Get Property    ${CATEGORY_SELECT_SELECTOR}    value    ==    ${CATEGORY_VALUE_EVENT}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    enabled    timeout=${TIMEOUT}
    Submit Task Form
    Task Should Be In Cell    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}
    Task Count Should Be    1
    Lane Count Should Be    ${LANE_EVENT}    1
    Lane Count Should Be    ${LANE_HEALTH}    0
    Lane Count Should Be    ${LANE_QUALITY}    0
    Lane Count Should Be    ${LANE_HOUSE}    0
    Get Property    ${TASK_INPUT_SELECTOR}    value    ==    ${EMPTY}
    Get Property    ${CATEGORY_SELECT_SELECTOR}    value    ==    ${EMPTY}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    disabled    timeout=${TIMEOUT}
    Wait For Function    (el) => document.activeElement === el    ${TASK_INPUT_SELECTOR}    timeout=${TIMEOUT}
    Task Action Should Be Available    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}    ${FORWARD_ARROW_SELECTOR}
    Task Action Should Be Available    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}    ${DELETE_BUTTON_SELECTOR}
    Task Action Should Not Be Available    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}    ${BACKWARD_ARROW_SELECTOR}

S-03 Add Button Disabled For Empty Whitespace Or Missing Category
    [Documentation]    The submit button stays disabled for empty titles, missing categories and
    ...    whitespace-only titles, and no task is created.
    [Tags]    validation    negative
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    disabled
    Fill Text    ${TASK_INPUT_SELECTOR}    ${TASK_TEAM_MEETING}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    disabled
    Select Options By    ${CATEGORY_SELECT_SELECTOR}    label    ${LANE_EVENT}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    enabled    timeout=${TIMEOUT}
    Fill Text    ${TASK_INPUT_SELECTOR}    ${SPACE}${SPACE}${SPACE}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    disabled    timeout=${TIMEOUT}
    Press Keys    ${TASK_INPUT_SELECTOR}    Enter
    No Tasks Should Be Rendered
    All Lane Counts Should Be Zero
    Clear Text    ${TASK_INPUT_SELECTOR}
    Get Property    ${TASK_INPUT_SELECTOR}    value    ==    ${EMPTY}
    Wait For Elements State    ${ADD_BUTTON_SELECTOR}    disabled
    No Tasks Should Be Rendered
    Task Should Not Exist    ${TASK_TEAM_MEETING}
    Stored Task Count Should Be    0

S-04 Move Task Forward And Backward With Arrow Buttons
    [Documentation]    Arrow controls move a task through the three stages and are hidden at the
    ...    stage boundaries; the lane counter is unaffected by stage changes.
    [Tags]    functional    state-transition
    Add Task    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}
    Task Action Should Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_TODO}    ${FORWARD_ARROW_SELECTOR}
    Task Action Should Not Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_TODO}    ${BACKWARD_ARROW_SELECTOR}
    Move Task To Next Stage    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_TODO}    ${STAGE_DOING}
    Task Action Should Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DOING}    ${FORWARD_ARROW_SELECTOR}
    Task Action Should Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DOING}    ${BACKWARD_ARROW_SELECTOR}
    Lane Count Should Be    ${LANE_EVENT}    1
    Move Task To Next Stage    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DOING}    ${STAGE_DONE}
    Task Action Should Not Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DONE}    ${FORWARD_ARROW_SELECTOR}
    Task Action Should Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DONE}    ${BACKWARD_ARROW_SELECTOR}
    Move Task To Previous Stage    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DONE}    ${STAGE_DOING}
    Task Action Should Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DOING}    ${FORWARD_ARROW_SELECTOR}
    Task Action Should Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DOING}    ${BACKWARD_ARROW_SELECTOR}
    Move Task To Previous Stage    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_DOING}    ${STAGE_TODO}
    Task Action Should Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_TODO}    ${FORWARD_ARROW_SELECTOR}
    Task Action Should Not Be Available    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_TODO}    ${BACKWARD_ARROW_SELECTOR}
    Task Count Should Be    1
    Lane Count Should Be    ${LANE_EVENT}    1
    Lane Count Should Be    ${LANE_HEALTH}    0
    Lane Count Should Be    ${LANE_QUALITY}    0
    Lane Count Should Be    ${LANE_HOUSE}    0
    Cell Should Be Empty    ${LANE_EVENT}    ${STAGE_DOING}
    Cell Should Be Empty    ${LANE_EVENT}    ${STAGE_DONE}
    Stored Task Should Match    ${TASK_PREPARE_AGENDA}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_EVENT}

S-05 Tasks Persist After Reload
    [Documentation]    Title, category and stage survive a reload and the persisted objects keep
    ...    the expected status and category codes.
    [Tags]    functional    persistence
    Add Task    ${TASK_TEAM_MEETING}    ${LANE_EVENT}
    Add Task    ${TASK_MORNING_RUN}    ${LANE_HEALTH}
    Lane Count Should Be    ${LANE_EVENT}    1
    Lane Count Should Be    ${LANE_HEALTH}    1
    Move Task To Next Stage    ${TASK_MORNING_RUN}    ${LANE_HEALTH}    ${STAGE_TODO}    ${STAGE_DOING}
    Task Should Be In Cell    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}
    Stored Task Count Should Be    2
    Stored Task Should Match    ${TASK_TEAM_MEETING}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_EVENT}
    Stored Task Should Match    ${TASK_MORNING_RUN}    ${TASK_STATUS_DOING}    ${CATEGORY_VALUE_HEALTH}
    Reload
    Wait Until Board Is Ready
    Task Should Be In Cell    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}
    Task Should Be In Cell    ${TASK_MORNING_RUN}    ${LANE_HEALTH}    ${STAGE_DOING}
    Task Count Should Be    2
    Lane Count Should Be    ${LANE_EVENT}    1
    Lane Count Should Be    ${LANE_HEALTH}    1
    Lane Count Should Be    ${LANE_QUALITY}    0
    Lane Count Should Be    ${LANE_HOUSE}    0
    Cell Should Be Empty    ${LANE_EVENT}    ${STAGE_DOING}
    Cell Should Be Empty    ${LANE_EVENT}    ${STAGE_DONE}
    Cell Should Be Empty    ${LANE_HEALTH}    ${STAGE_TODO}
    Cell Should Be Empty    ${LANE_HEALTH}    ${STAGE_DONE}
    Stored Task Count Should Be    2
    Stored Task Should Match    ${TASK_TEAM_MEETING}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_EVENT}
    Stored Task Should Match    ${TASK_MORNING_RUN}    ${TASK_STATUS_DOING}    ${CATEGORY_VALUE_HEALTH}

S-06 Delete Single Task Removes Only That Task
    [Documentation]    Deleting one card removes only that card, decrements the counter, and the
    ...    deletion survives a reload.
    [Tags]    functional    data-integrity
    Add Task    ${TASK_TEAM_MEETING}    ${LANE_EVENT}
    Add Task    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}
    Lane Count Should Be    ${LANE_EVENT}    2
    Delete Task    ${TASK_PREPARE_AGENDA}    ${LANE_EVENT}    ${STAGE_TODO}
    Task Should Not Exist    ${TASK_PREPARE_AGENDA}
    Task Should Be In Cell    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}
    Task Count Should Be    1
    Lane Count Should Be    ${LANE_EVENT}    1
    Lane Count Should Be    ${LANE_HEALTH}    0
    Lane Count Should Be    ${LANE_QUALITY}    0
    Lane Count Should Be    ${LANE_HOUSE}    0
    Reload
    Wait Until Board Is Ready
    Task Should Not Exist    ${TASK_PREPARE_AGENDA}
    Task Should Be In Cell    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}
    Task Count Should Be    1
    Lane Count Should Be    ${LANE_EVENT}    1
    Stored Task Count Should Be    1
    Stored Task Should Match    ${TASK_TEAM_MEETING}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_EVENT}
    Stored Task Should Not Exist    ${TASK_PREPARE_AGENDA}

S-07 Open And Close Options Modal
    [Documentation]    The Options modal opens with all actions, closes with Escape, and closes
    ...    with the "Fechar" button without side effects on the board or storage.
    [Tags]    functional    modal
    Add Task    ${TASK_TEAM_MEETING}    ${LANE_EVENT}
    ${tasks_before}=    Get Stored Tasks
    Open Options Modal
    Get Attribute    ${OPTIONS_BUTTON_SELECTOR}    aria-expanded    ==    true
    Get Text    ${MODAL_TITLE_SELECTOR}    ==    ${MODAL_TITLE_TEXT}
    Get Text    ${DELETE_ALL_ACTION_SELECTOR}    ==    ${DELETE_ALL_LABEL}
    Wait For Elements State    ${UPLOAD_ACTION_SELECTOR}    visible    timeout=${TIMEOUT}
    Wait For Elements State    ${EXPORT_ACTION_SELECTOR}    visible    timeout=${TIMEOUT}
    Wait For Function    () => { const dialog = document.querySelector('[role="dialog"]'); return dialog !== null && dialog.contains(document.activeElement); }    timeout=${TIMEOUT}
    Close Options Modal With Escape
    Get Attribute    ${OPTIONS_BUTTON_SELECTOR}    aria-expanded    ==    false
    Task Should Be In Cell    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}
    Lane Count Should Be    ${LANE_EVENT}    1
    Open Options Modal
    Close Options Modal With Button
    Get Attribute    ${OPTIONS_BUTTON_SELECTOR}    aria-expanded    ==    false
    Wait For Elements State    ${BOARD_SELECTOR}    visible
    Task Count Should Be    1
    Lane Count Should Be    ${LANE_EVENT}    1
    No Feedback Message Should Be Shown
    ${tasks_after}=    Get Stored Tasks
    Should Be Equal    ${tasks_after}    ${tasks_before}

S-08 Delete All Tasks Requires Two Step Confirmation
    [Documentation]    "Apagar tudo" needs a second confirmation click, then clears the board,
    ...    shows the success message and keeps the board empty after a reload.
    [Tags]    functional    destructive
    Add Task    ${TASK_TEAM_MEETING}    ${LANE_EVENT}
    Add Task    ${TASK_MORNING_RUN}    ${LANE_HEALTH}
    Add Task    ${TASK_READ_PAGES}    ${LANE_QUALITY}
    Stored Task Count Should Be    3
    Open Options Modal
    Get Text    ${DELETE_ALL_ACTION_SELECTOR}    ==    ${DELETE_ALL_LABEL}
    Wait For Elements State    ${DELETE_ALL_ACTION_SELECTOR}    enabled    timeout=${TIMEOUT}
    Click    ${DELETE_ALL_ACTION_SELECTOR}
    Get Text    ${DELETE_ALL_ACTION_SELECTOR}    ==    ${DELETE_ALL_CONFIRM_LABEL}
    Options Modal Should Be Open
    Task Count Should Be    3
    Lane Count Should Be    ${LANE_EVENT}    1
    Lane Count Should Be    ${LANE_HEALTH}    1
    Lane Count Should Be    ${LANE_QUALITY}    1
    Stored Task Count Should Be    3
    Click    ${DELETE_ALL_ACTION_SELECTOR}
    Options Modal Should Be Closed
    No Tasks Should Be Rendered
    All Lane Counts Should Be Zero
    Feedback Message Should Be    ${MSG_DELETE_ALL_SUCCESS}
    Stored Task Count Should Be    0
    Reload
    Wait Until Board Is Ready
    No Tasks Should Be Rendered
    All Lane Counts Should Be Zero
    Open Options Modal
    Wait For Elements State    ${DELETE_ALL_ACTION_SELECTOR}    disabled    timeout=${TIMEOUT}
    Close Options Modal With Button
    No Tasks Should Be Rendered

S-09 Import Valid Txt File Adds Tasks To Mapped Categories
    [Documentation]    A valid four-line TXT import creates one task per category in "A fazer" and
    ...    reports the success message.
    [Tags]    integration    import
    ${file_path}=    Create Test Data File    ${IMPORT_VALID_FILENAME}    ${IMPORT_VALID_CONTENT}
    Open Import File Picker    ${file_path}
    Feedback Message Should Be    ${MSG_IMPORT_SUCCESS}
    Get Element Count    ${FEEDBACK_ERROR_SELECTOR}    ==    0
    Task Count Should Be    4
    Task Should Be In Cell    ${TASK_TEAM_MEETING}    ${LANE_EVENT}    ${STAGE_TODO}
    Task Should Be In Cell    ${TASK_MORNING_RUN}    ${LANE_HEALTH}    ${STAGE_TODO}
    Task Should Be In Cell    ${TASK_READ_PAGES}    ${LANE_QUALITY}    ${STAGE_TODO}
    Task Should Be In Cell    ${TASK_WASH_DISHES}    ${LANE_HOUSE}    ${STAGE_TODO}
    All Lane Counts Should Be    1
    FOR    ${lane}    IN    @{LANES}
        Cell Should Be Empty    ${lane}    ${STAGE_DOING}
        Cell Should Be Empty    ${lane}    ${STAGE_DONE}
    END
    Get Property    ${FILE_INPUT_SELECTOR}    value    ==    ${EMPTY}
    Stored Task Count Should Be    4
    Stored Task Should Match    ${TASK_TEAM_MEETING}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_EVENT}
    Stored Task Should Match    ${TASK_MORNING_RUN}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_HEALTH}
    Stored Task Should Match    ${TASK_READ_PAGES}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_QUALITY}
    Stored Task Should Match    ${TASK_WASH_DISHES}    ${TASK_STATUS_TODO}    ${CATEGORY_VALUE_HOUSE}

S-10 Reject Non Txt Extension On Import
    [Documentation]    Non-TXT files are rejected with the extension error and create no tasks,
    ...    even when they bypass the file picker filter.
    [Tags]    validation    negative    import
    ${csv_path}=    Create Test Data File    ${IMPORT_INVALID_CSV_FILENAME}    ${IMPORT_INVALID_CSV_CONTENT}
    Import File By Selector    ${csv_path}
    Feedback Message Should Be    ${MSG_EXTENSION_ERROR}    error
    No Tasks Should Be Rendered
    All Lane Counts Should Be Zero
    Stored Task Count Should Be    0
    Get Property    ${FILE_INPUT_SELECTOR}    value    ==    ${EMPTY}
    ${json_path}=    Create Test Data File    ${IMPORT_INVALID_JSON_FILENAME}    ${IMPORT_INVALID_JSON_CONTENT}
    Import File By Selector    ${json_path}
    Feedback Message Should Be    ${MSG_EXTENSION_ERROR}    error
    No Tasks Should Be Rendered
    All Lane Counts Should Be Zero
    Reload
    Wait Until Board Is Ready
    No Tasks Should Be Rendered
    All Lane Counts Should Be Zero
    Stored Task Count Should Be    0

S-11 Export Tasks As Tarefas Txt
    [Documentation]    Exporting produces tarefas.txt with one quoted title plus category code per
    ...    task, closes the modal and leaves the board unchanged.
    [Tags]    integration    export
    Add Task    ${TASK_TEAM_MEETING}    ${LANE_EVENT}
    Add Task    ${TASK_MORNING_RUN}    ${LANE_HEALTH}
    Add Task    ${TASK_READ_PAGES}    ${LANE_QUALITY}
    Add Task    ${TASK_WASH_DISHES}    ${LANE_HOUSE}
    All Lane Counts Should Be    1
    ${path}=    Export Tasks As Txt
    ${lines}=    Read Non Empty Lines    ${path}
    Length Should Be    ${lines}    4
    FOR    ${line}    IN    @{lines}
        Should Match Regexp    ${line}    ^"[^"]+", [0-3]$
    END
    ${expected_lines}=    Create List
    ...    "Team meeting", 0
    ...    "Morning run", 1
    ...    "Read 20 pages", 2
    ...    "Wash the dishes", 3
    Lists Should Be Equal    ${lines}    ${expected_lines}    ignore_order=True
    Task Count Should Be    4
    All Lane Counts Should Be    1
    Stored Task Count Should Be    4

S-12 Download Template Txt File
    [Documentation]    The page-level template link downloads template-tarefas.txt with the four
    ...    example lines using category codes 0-3 and has no side effects on the board.
    [Tags]    functional    download
    Wait For Elements State    ${TEMPLATE_LINK_SELECTOR}    visible    timeout=${TIMEOUT}
    Get Attribute    ${TEMPLATE_LINK_SELECTOR}    download    ==    ${TEMPLATE_FILENAME}
    Get Attribute    ${TEMPLATE_LINK_SELECTOR}    href    *=    ${TEMPLATE_FILENAME}
    ${path}=    Download Template Txt
    ${lines}=    Read Non Empty Lines    ${path}
    Length Should Be    ${lines}    4
    FOR    ${line}    IN    @{lines}
        Should Match Regexp    ${line}    ^"[^"]+", [0-3]$
    END
    ${expected_lines}=    Create List    @{TEMPLATE_EXPECTED_LINES}
    Lists Should Be Equal    ${lines}    ${expected_lines}    ignore_order=True
    Get Element Count    ${LANE_SELECTOR}    ==    4
    No Tasks Should Be Rendered
    All Lane Counts Should Be Zero
    Stored Task Count Should Be    0
