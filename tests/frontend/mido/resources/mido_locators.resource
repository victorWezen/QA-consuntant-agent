*** Settings ***
Documentation     Locator map for the MIDO task board (Momentum).
...               Centralizes Playwright selectors verified against the deployed SvelteKit
...               bundle and provides locator-builder keywords for scoped queries.
Library           Browser
Library           String


*** Variables ***
# Page structure
${BOARD_SELECTOR}                 css=#board
${LANE_SELECTOR}                  css=section.lane
${LANE_NAMES_SELECTOR}            css=h2.lane-name
${LANE_COUNT_SELECTOR}            css=.lane-count
${CELL_SELECTOR}                  css=div.lane-cell
${CELL_LABEL_SELECTOR}            css=span.cell-label
${TASK_TITLES_SELECTOR}           css=span.task-title

# Add-task form
${TASK_INPUT_SELECTOR}            css=input[aria-label="Nova tarefa"]
${CATEGORY_SELECT_SELECTOR}       css=select[aria-label="Categoria da tarefa"]
${CATEGORY_PLACEHOLDER_SELECTOR}  css=select[aria-label="Categoria da tarefa"] >> css=option[value=""]
${ADD_BUTTON_SELECTOR}            css=button[type="submit"]

# Options modal
${OPTIONS_BUTTON_SELECTOR}        css=button[aria-label="Opções"]
${DIALOG_SELECTOR}                css=[role="dialog"]
${MODAL_TITLE_SELECTOR}           css=#menu-title
${CLOSE_BUTTON_SELECTOR}          css=button[aria-label="Fechar"]
${UPLOAD_ACTION_SELECTOR}         ${DIALOG_SELECTOR} >> text=Enviar anexo
${EXPORT_ACTION_SELECTOR}         ${DIALOG_SELECTOR} >> text=Exportar como txt
${DELETE_ALL_ACTION_SELECTOR}     ${DIALOG_SELECTOR} >> css=button.menu-option--danger

# Import / export
${FILE_INPUT_SELECTOR}            css=input.file-input
${FILE_INPUT_LABEL_SELECTOR}      css=input[aria-label="Anexar arquivo .txt"]
${FEEDBACK_ANY_SELECTOR}          css=p.file-message
${FEEDBACK_OK_SELECTOR}           css=p.file-message:not(.file-message--error)
${FEEDBACK_ERROR_SELECTOR}        css=p.file-message.file-message--error
${TEMPLATE_LINK_SELECTOR}         css=a[download="template-tarefas.txt"]

# Task card actions (scoped inside a task card by the keywords below)
${FORWARD_ARROW_SELECTOR}         css=button.icon:has-text("→")
${BACKWARD_ARROW_SELECTOR}        css=button.icon:has-text("←")
${DELETE_BUTTON_SELECTOR}         css=button.icon--danger


*** Keywords ***
Lane Locator
    [Documentation]    Returns the selector of the lane section with the given name.
    [Arguments]    ${lane_name}
    ${locator}=    Set Variable    css=section.lane:has(h2.lane-name:text-is("${lane_name}"))
    RETURN    ${locator}

Cell Locator
    [Documentation]    Returns the selector of a stage cell scoped to its lane.
    [Arguments]    ${lane_name}    ${stage_name}
    ${lane}=    Lane Locator    ${lane_name}
    ${locator}=    Set Variable    ${lane} >> css=div.lane-cell[aria-label="${lane_name} — ${stage_name}"]
    RETURN    ${locator}

Task Locator
    [Documentation]    Returns the selector of a task card scoped to the given cell.
    [Arguments]    ${cell_locator}    ${task_title}
    ${locator}=    Set Variable    ${cell_locator} >> css=li:has(span.task-title:text-is("${task_title}"))
    RETURN    ${locator}

Task Locator Anywhere
    [Documentation]    Returns the selector of a task card regardless of lane and stage.
    [Arguments]    ${task_title}
    ${locator}=    Set Variable    css=li:has(span.task-title:text-is("${task_title}"))
    RETURN    ${locator}
