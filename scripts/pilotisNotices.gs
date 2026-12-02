// Add PILOTIS_URL and PILOTIS_NOTICE_SECRET in Apps Script → Project settings → Script properties.
function installPilotisNotices() {
  const installed = ScriptApp.getProjectTriggers().some((trigger) => trigger.getHandlerFunction() === 'runPilotisNotices');
  if (!installed) ScriptApp.newTrigger('runPilotisNotices').timeBased().everyMinutes(15).create();
}

function runPilotisNotices() {
  const properties = PropertiesService.getScriptProperties();
  const base = properties.getProperty('PILOTIS_URL');
  const secret = properties.getProperty('PILOTIS_NOTICE_SECRET');
  if (!base || !/^https:\/\/[^/]+\/?$/.test(base) || !secret || secret.length < 32) {
    throw new Error('Preencha PILOTIS_URL e PILOTIS_NOTICE_SECRET nas propriedades do script.');
  }
  const response = UrlFetchApp.fetch(base.replace(/\/$/, '') + '/api/notifications/run', {
    method: 'post', headers: { Authorization: 'Bearer ' + secret }, followRedirects: false, muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) throw new Error('Pilotis recusou a execução dos avisos (' + response.getResponseCode() + ').');
  const { email } = JSON.parse(response.getContentText());
  if (email) MailApp.sendEmail(email.to, email.subject, email.body);
}
