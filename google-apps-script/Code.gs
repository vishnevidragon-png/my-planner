/**
 * My Planner — Google Calendar bridge
 * Deploy as a Web app: Execute as "User accessing the web app";
 * Who has access: "Anyone with Google account".
 */

function doGet() {
  try {
    const calendar = CalendarApp.getDefaultCalendar();
    const plannerUrl = 'https://vishnevidragon-png.github.io/my-planner/';
    const account = escapeHtml_(Session.getActiveUser().getEmail() || 'Google аккаунт');
    return HtmlService.createHtmlOutput(
      '<!doctype html><html><head><meta charset="utf-8">' +
      '<meta http-equiv="refresh" content="3;url=' + plannerUrl + '">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
      '<body><main style="font:16px Arial,sans-serif;max-width:560px;margin:60px auto;padding:24px;line-height:1.5">' +
      '<h2>My Planner подключён к Google Calendar</h2>' +
      '<p>Доступ к календарю подтверждён для аккаунта: <b>' + account + '</b>.</p>' +
      '<p>Через 3 секунды вернём тебя в планер.</p>' +
      '<p><a href="' + plannerUrl + '" style="display:inline-block;padding:12px 18px;background:#333;color:#fff;text-decoration:none;border-radius:8px">Вернуться в планер</a></p>' +
      '</main></body></html>'
    ).setTitle('My Planner — подключение');
  } catch (err) {
    return HtmlService.createHtmlOutput(
      '<main style="font:16px Arial,sans-serif;max-width:560px;margin:60px auto;padding:24px;line-height:1.5">' +
      '<h2>Не удалось открыть Google Calendar</h2><p>' + escapeHtml_(String(err)) + '</p></main>'
    );
  }
}

function doPost(e) {
  try {
    if (!e || !e.parameter || !e.parameter.payload) {
      throw new Error('Не получены задачи из My Planner.');
    }
    const payload = JSON.parse(e.parameter.payload);
    const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
    const timezone = String(payload.timeZone || Session.getScriptTimeZone());
    if (!tasks.length) throw new Error('Нет задач для переноса.');

    const calendar = CalendarApp.getDefaultCalendar();
    const props = PropertiesService.getUserProperties();
    let created = 0;
    let updated = 0;
    const failures = [];

    tasks.forEach(function(task) {
      try {
        if (!task.id || !task.title || !/^\\d{4}-\\d{2}-\\d{2}$/.test(task.date) || !/^\\d{2}:\\d{2}$/.test(task.time)) {
          throw new Error('Некорректные данные задачи.');
        }
        const start = Utilities.parseDate(task.date + ' ' + task.time, timezone, 'yyyy-MM-dd HH:mm');
        const end = new Date(start.getTime() + 30 * 60000);
        const key = 'myplanner_event_' + String(task.id).replace(/[^a-zA-Z0-9_-]/g, '_');
        const savedId = props.getProperty(key);
        let event = savedId ? calendar.getEventById(savedId) : null;
        const description = [
          'Создано в My Planner',
          'Категория: ' + (task.category || 'Другое'),
          'Приоритет: ' + (task.priority || 'Средний'),
          'Статус: ' + (task.done ? 'Выполнено' : 'Активно')
        ].join('\\n');

        if (event) {
          event.setTitle(String(task.title));
          event.setTime(start, end);
          event.setDescription(description);
          updated++;
        } else {
          event = calendar.createEvent(String(task.title), start, end, { description: description });
          props.setProperty(key, event.getId());
          created++;
        }
      } catch (err) {
        failures.push(String(task.title || 'Задача') + ': ' + String(err));
      }
    });

    const message = 'Готово! Создано: ' + created + '. Обновлено: ' + updated + '. Ошибок: ' + failures.length + '.';
    return HtmlService.createHtmlOutput(
      '<main style="font:16px Arial,sans-serif;max-width:620px;margin:60px auto;padding:24px;line-height:1.5">' +
      '<h2>Перенос завершён</h2><p>' + escapeHtml_(message) + '</p>' +
      (failures.length ? '<h3>Не удалось перенести:</h3><ul>' + failures.map(function(x) { return '<li>' + escapeHtml_(x) + '</li>'; }).join('') + '</ul>' : '') +
      '<p>Можешь закрыть это окно и вернуться в My Planner.</p></main>'
    ).setTitle('My Planner — перенос задач');
  } catch (err) {
    return HtmlService.createHtmlOutput(
      '<main style="font:16px Arial,sans-serif;max-width:560px;margin:60px auto;padding:24px;line-height:1.5">' +
      '<h2>Не удалось перенести задачи</h2><p>' + escapeHtml_(String(err)) + '</p></main>'
    ).setTitle('My Planner — ошибка');
  }
}

function escapeHtml_(value) {
  return String(value).replace(/[&<>"']/g, function(ch) {
    return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]);
  });
}
