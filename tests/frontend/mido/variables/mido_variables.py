"""Configuration and shared test data for the MIDO task board sanity suite.

All values can be overridden from the command line, e.g.
``robot --variable BASE_URL:https://example.test/ ...``.
"""

import os as _os

# ---------------------------------------------------------------------------
# Environment / runner configuration
# ---------------------------------------------------------------------------
BASE_URL = _os.getenv("MIDO_BASE_URL", "https://emiliandro.github.io/mido-lista-de-tarefas/")
BROWSER = _os.getenv("MIDO_BROWSER", "chromium")
HEADLESS = _os.getenv("MIDO_HEADLESS", "True")

# Timeouts and emulation (sanity baseline: local runner, Chromium, 1280x720).
TIMEOUT = "20s"
VIEWPORT = {"width": 1280, "height": 720}
LOCALE = "pt-BR"

# Persistence contract of the application (client-side only).
STORAGE_KEY = "todo-tasks"

# ---------------------------------------------------------------------------
# Board domain data (UI labels are PT-BR and are used as locators)
# ---------------------------------------------------------------------------
LANE_EVENT = "Evento do dia"
LANE_HEALTH = "Saúde"
LANE_QUALITY = "Qualidade de vida"
LANE_HOUSE = "Tarefa doméstica"
LANES = [LANE_EVENT, LANE_HEALTH, LANE_QUALITY, LANE_HOUSE]

STAGE_TODO = "A fazer"
STAGE_DOING = "Em andamento"
STAGE_DONE = "Concluído"
STAGES = [STAGE_TODO, STAGE_DOING, STAGE_DONE]

# Category values used by the application state / export format.
CATEGORY_VALUE_EVENT = "event"
CATEGORY_VALUE_HEALTH = "health"
CATEGORY_VALUE_QUALITY = "quality"
CATEGORY_VALUE_HOUSE = "house"

TASK_STATUS_TODO = "todo"
TASK_STATUS_DOING = "doing"
TASK_STATUS_DONE = "done"

# ---------------------------------------------------------------------------
# Expected UI copy
# ---------------------------------------------------------------------------
PAGE_TITLE = "Momentum — um quadro de tarefas simples"
MODAL_TITLE_TEXT = "Opções"
ADD_BUTTON_TEXT = "Adicionar tarefa"
DELETE_ALL_LABEL = "Apagar tudo"
DELETE_ALL_CONFIRM_LABEL = "Confirmar apagar tudo?"
MSG_IMPORT_SUCCESS = "4 tarefas adicionadas."
MSG_DELETE_ALL_SUCCESS = "Todas as tarefas foram apagadas."
MSG_EXTENSION_ERROR = "Apenas arquivos .txt são aceitos."

# ---------------------------------------------------------------------------
# Files used by the import/export scenarios
# ---------------------------------------------------------------------------
EXPORT_FILENAME = "tarefas.txt"
TEMPLATE_FILENAME = "template-tarefas.txt"
IMPORT_VALID_FILENAME = "sanity-import-valid.txt"
IMPORT_INVALID_CSV_FILENAME = "sanity-import-invalid.csv"
IMPORT_INVALID_JSON_FILENAME = "sanity-import-invalid.json"

# ---------------------------------------------------------------------------
# Test data
# ---------------------------------------------------------------------------
TASK_TEAM_MEETING = "Team meeting"
TASK_MORNING_RUN = "Morning run"
TASK_READ_PAGES = "Read 20 pages"
TASK_WASH_DISHES = "Wash the dishes"
TASK_PREPARE_AGENDA = "Prepare agenda"

IMPORT_VALID_CONTENT = "\n".join(
    [
        '"Team meeting", 0',
        '"Morning run", 1',
        '"Read 20 pages", 2',
        '"Wash the dishes", 3',
    ]
)

IMPORT_INVALID_CSV_CONTENT = '"Team meeting", 0'
IMPORT_INVALID_JSON_CONTENT = '[{"title":"Team meeting","category":"event"}]'

TEMPLATE_EXPECTED_LINES = [
    '"Reunião da equipe", 0',
    '"Correr 5 km", 1',
    '"Ler 20 páginas", 2',
    '"Lavar a louça", 3',
]
