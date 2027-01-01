// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// Mail for Mahjong at the Jade Table. This runs in Google Apps Script inside the Gmail account below, so its emails
// come from that address. The website's Contact us form calls it after a message has been saved to the Studio inbox.
//   1. The customer gets a confirmation. Its words are fixed: nothing typed into the form goes to the customer's
//      address, so nobody can use this to send their own words to strangers.
//   2. The Jade Table mailbox gets a copy, so you hear about new messages with the Studio closed.
// Set it up: script.google.com, signed in as the address below > New project > paste this over everything > Deploy >
// New deployment > Web app > Execute as: Me > Who has access: Anyone > Deploy. Then give the web app URL to the website.

const MAILBOX = 'mahjong.at.jadetable@gmail.com';
const TEAM = 'Mahjong at the Jade Table';
const DAILY_LIMIT = 40;            // messages a day; Gmail allows about 100 emails a day and each message uses up to two
const SEND_ME_A_COPY = true;       // change to false to stop the copies

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const d = JSON.parse(e.postData.contents), cut = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const email = cut(d.email, 120).toLowerCase();
    if (!/^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(email)) return done();
    const props = PropertiesService.getScriptProperties(), today = new Date().toISOString().slice(0, 10);
    const sent = props.getProperty('day') === today ? Number(props.getProperty('sent')) || 0 : 0;
    if (sent >= DAILY_LIMIT || MailApp.getRemainingDailyQuota() < 3) return done();
    props.setProperties({ day: today, sent: String(sent + 1) });

    // one confirmation an hour for each address, however many messages it sends
    const cache = CacheService.getScriptCache(), key = 'to:' + email;
    if (!cache.get(key)) { cache.put(key, '1', 3600); confirmTo(email); }

    if (SEND_ME_A_COPY) MailApp.sendEmail({
      to: MAILBOX, replyTo: email, name: 'Jade Table website', subject: 'New message: ' + cut(d.subject, 120),
      body: 'From: ' + cut(d.name, 60) + ' <' + email + '>\nPhone: ' + (cut(d.phone, 30) || 'not given') + '\nSubject: ' + cut(d.subject, 120) + '\n\n' + String(d.text || '').slice(0, 2000)
        + '\n\n----------\nThis is also in the Studio inbox: https://www.playjadetable.com/admin/',
    });
  } catch (x) { console.error(x); } finally { lock.releaseLock(); }
  return done();
}

function confirmTo(email) {
  MailApp.sendEmail({
    to: email, replyTo: MAILBOX, name: TEAM, subject: 'We got your message',
    body: 'Hello,\n\nThank you for contacting Mahjong at the Jade Table. Your message reached us, and someone from our team will reply by email from this address.\n\n'
      + 'If you want to add anything, just reply to this email.\n\nSee you at the table,\n' + TEAM + '\n' + MAILBOX + '\nhttps://www.playjadetable.com\n\n'
      + 'If you didn’t contact us, someone may have typed your address by mistake. You can ignore this email.',
  });
}

const done = () => ContentService.createTextOutput('ok');
// opening the web app URL in a browser shows that it's switched on
function doGet() { return ContentService.createTextOutput('Jade Table mail is on.'); }
// Press Run on this one first: Google asks for permission once, and you get a sample confirmation.
function sendMeATest() { confirmTo(MAILBOX); }
