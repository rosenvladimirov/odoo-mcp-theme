# Copyright 2026 Rosen Vladimirov <vladimirov.rosen@gmail.com>
# License LGPL-3.0 or later (https://www.gnu.org/licenses/lgpl).

import re

from odoo import models
from odoo.modules.module import get_manifest

# Глифът отива в class="fa …" на плочката — само име на FontAwesome 4.7
_MCP_ICON_RE = re.compile(r"^fa-[a-z0-9-]{1,48}$")
_MCP_HUE_RE = re.compile(r"^[a-z]{1,16}$")


def mcp_manifest_icon(module):
    """Иконката на приложението от манифеста на модула му: ключ `mcp_icon`.

    Стойността е глиф (`"fa-folder-open-o"`) или глиф и цветова група на
    темата (`["fa-folder-open-o", "work"]`). Връща `[глиф, група|None]` или
    None, ако ключът липсва или не е валиден.
    """
    if not module:
        return None
    value = get_manifest(module).get("mcp_icon")
    if isinstance(value, str):
        glyph, hue = value, None
    elif isinstance(value, (list, tuple)) and 1 <= len(value) <= 2:
        glyph, hue = value[0], value[1] if len(value) == 2 else None
    else:
        return None
    if not isinstance(glyph, str) or not _MCP_ICON_RE.match(glyph):
        return None
    if not (isinstance(hue, str) and _MCP_HUE_RE.match(hue)):
        hue = None
    return [glyph, hue]


class IrUiMenu(models.Model):
    _inherit = "ir.ui.menu"

    def load_web_menus(self, debug):
        """Приложенията носят и `mcpIcon` от манифеста на модула си — док
        панелът, решетката и навигацията на темата рисуват плочка с този
        глиф; той бие картата APP_ICONS, която е само отстъпът."""
        menus = super().load_web_menus(debug)
        for menu in menus.values():
            if menu.get("id") == "root" or menu.get("id") != menu.get("appID"):
                continue
            module = (menu.get("xmlid") or "").partition(".")[0]
            icon = mcp_manifest_icon(module)
            if icon:
                menu["mcpIcon"] = icon
        return menus
