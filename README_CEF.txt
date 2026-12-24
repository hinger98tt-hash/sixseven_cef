====================================================================
  SixSeven RolePlay — Инструкция по системе CEF (samp-cef v1.4.1)
====================================================================

1. ЧТО УСТАНОВЛЕНО В ПРОЕКТЕ D:\SixSevenRp
--------------------------------------------------------------------
  - plugins/cef.so          — серверный плагин для Linux (хостинг)
  - plugins/cef.dll         — серверный плагин для Windows (локальный тест)
  - pawno/include/cef.inc   — инклуд samp-cef v1.4.1
  - server.cfg              — добавлен cef.so в строку plugins
  - scriptfiles/cef_config.ini — настройки URL и debug (без перекомпиляции!)
  - gamemodes/Mod.pwn       — внедрена система CEF (ядро, HUD, спидометр, /mm)
  - gamemodes/Mod.amx       — скомпилированный мод
  - cef_ui/                 — готовый фронтенд (index.html, styles.css, app.js)

  Резервные копии до внедрения:
  - gamemodes/Mod.pwn.bak-pre-cef-20261224
  - gamemodes/Mod.amx.bak-pre-cef-20261224
  - server.cfg.bak-pre-cef-20261224

2. ГДЕ РАЗМЕСТИТЬ ФРОНТЕНД (папка cef_ui/)
--------------------------------------------------------------------
  Вариант А — На веб-хостинге / VPS / GitHub Pages (для всех игроков):
    1) Загрузите содержимое папки cef_ui/ (index.html, styles.css, app.js)
       на любой веб-сервер (например, https://your-site.ru/cef/).
    2) Откройте scriptfiles/cef_config.ini и пропишите:
         url = https://your-site.ru/cef/index.html
       (или измените прямо в игре админ-командой 8+ lvl: /cefurl https://...)

  Вариант Б — Локальный тест на этом ПК:
    1) Запустите cef_ui\start_cef_server.bat (поднимет http://127.0.0.1:8080/index.html).
    2) В scriptfiles/cef_config.ini уже прописан http://127.0.0.1:8080/index.html.
    3) Также можно просто открыть cef_ui\index.html в обычном браузере Chrome/Edge —
       автоматически включится режим предпросмотра (Preview Mode) с тестовыми данными.

3. КЛИЕНТСКАЯ ЧАСТЬ ДЛЯ ИГРОКОВ (GTA: San Andreas + SA-MP 0.3.7)
--------------------------------------------------------------------
  Игроки БЕЗ клиентского samp-cef продолжают играть как раньше (автоматически
  остаются классический логотип, шкала сытости, спидометр и диалоги /mm).

  Чтобы видеть CEF-интерфейсы, игроку нужен клиентский плагин ZOTTCE/samp-cef v1.4.1:
    https://github.com/ZOTTCE/samp-cef/releases/tag/v1.4.1
  Файлы распаковываются в корень папки с GTA San Andreas (рядом с gta_sa.exe):
    - cef.asi (в корень GTA SA, требуется ASI Loader)
    - папка cef/ (client.dll, renderer.exe, libcef.dll и ресурсы Chromium 89)

4. КОМАНДЫ В ИГРЕ
--------------------------------------------------------------------
  Для всех игроков:
    /mm, /menu, /donate — открыть CEF-меню игрока (ESC закрывает)
    /cef                — статус подключения CEF и состояние модулей
    /cefhud             — вкл/выкл CEF HUD (возврат к классике)
    /cefspeedo          — вкл/выкл CEF Спидометр
    /cefmenu            — вкл/выкл CEF Меню /mm
    /cefreload          — перезагрузить CEF-интерфейс
    /ceftest            — отправить тестовое уведомление и обновить HUD

  Для администрации (8+ уровень):
    /cefurl [URL]       — сменить и сохранить URL интерфейса для всех игроков
    /cefdev             — открыть/закрыть Chromium DevTools

5. ЗАГРУЗКА НА ХОСТИНГ (2.26.49.117)
--------------------------------------------------------------------
  Когда FTP или файловый менеджер панели станет доступен, загрузите на сервер:
    1) plugins/cef.so
    2) server.cfg (убедитесь, что в plugins есть cef.so)
    3) scriptfiles/cef_config.ini (с вашим публичным URL до cef_ui/index.html)
    4) gamemodes/Mod.amx
  После загрузки перезапустите сервер и проверьте в server_log.txt:
    Loading plugin: cef.so -> Loaded.
    [CEF] Загружен конфиг cef_config.ini ...
    [CEF] Система инициализирована (HUD, Спидометр, /mm)
