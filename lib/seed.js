// Default content (the original static site). Used by `npm run seed` and by demo mode.
const { hashPassword, genPassword } = require('./auth');
const ROLES = require('./roles');

// [user id, name, member_type, department]
const MEMBERS = [
  ['aarav', 'Aarav Khanna', 'president', ''], ['naina', 'Naina Sethi', 'vice_president', ''], ['rohan', 'Rohan Mehta', 'general_secretary', ''],
  ['ishita', 'Ishita Tyagi', 'head', 'technical'], ['vihaan', 'Vihaan Bose', 'head', 'designing'], ['kiara', 'Kiara Dutta', 'head', 'social_media'],
  ['arjun', 'Arjun Malik', 'member', 'technical'], ['yash', 'Yash Verma', 'member', 'technical'], ['meera', 'Meera Iyer', 'member', 'designing'],
  ['tara', 'Tara Bhatia', 'member', 'designing'], ['dev', 'Dev Arora', 'member', 'social_media'], ['sana', 'Sana Qureshi', 'editor', ''],
];
const PROJECTS = [
  ['Relativ R', 'An experimental portfolio engine where layouts bend to your cursor.', ['Web', 'WebGL']],
  ['Petit.OS', 'A tiny browser OS for campus notices.', ['JS', 'UI']],
  ['Null Room', 'Generative posters from event data.', ['Art', 'Canvas']],
  ['Signal', 'Realtime study-group finder for BVIMR students. Concept prototype.', ['App', 'Concept']],
];
// [title, type, date, time, venue, description, capacity, registration_open, team_max, deadline]
const EVENTS = [
  ['Freshers Welcome Night', 'Community', '2026-09-12', '5:00 PM', 'Seminar Hall, BVIMR', 'Meet the room, see what we build, grab some chai.', null, false, 1, null],
  ['Intro to Git and GitHub', 'Workshop', '2026-10-04', '2:00 PM', 'Computer Lab 2', 'Commits, branches and pull requests, hands on.', null, false, 1, null],
  ['Hack the Room 24H', 'Hackathon', '2027-04-16', '10:00 AM', 'Main Lab, BVIMR', 'Twenty-four hours, teams of up to four, one problem statement revealed at the start. Bring a laptop and a charger.', 60, true, 4, '2027-04-12'],
  ['Git Gud Night', 'Workshop', '2027-05-02', '6:00 PM', 'Computer Lab 2', 'Rebase without fear. Bring a messy repo and we will untangle it together.', 40, true, 1, null],
  ['Design Crit Sprint', 'Studio', '2027-05-21', '4:00 PM', 'Studio 1', 'Bring work in progress. Get honest, useful feedback in short rounds.', 25, false, 1, null],
  ['Capture the Flag', 'Security', '2027-06-08', '11:00 AM', 'Main Lab, BVIMR', 'Beginner friendly CTF with web, crypto and forensics challenges.', null, false, 3, null],
  ['Open Source Sunday', 'Community', '2027-06-19', '11:00 AM', 'Online', 'Pick an issue, send a pull request, learn how maintainers think.', null, false, 1, null],
];
const DATES = [
  ['Hack the Room: team registration closes', '2027-04-12', 'Register your team before spots run out', 'Deadline'],
  ['Semester exams begin', '2027-05-10', 'No events scheduled this week', 'Campus'],
  ['Applications for core team open', '2027-06-01', 'Design, Dev, Events, Media and Security', 'Opening'],
];
const NEWS = [
  ['Hack the Room 24H registrations are open', 'Teams of up to four. Sixty spots, first come first served, then a waitlist.', '', ''],
  ['New: the Learning track starts in June', 'Web basics, design systems, data and a security lab. Open to every year.', '', ''],
];

// Inserts defaults ONLY into empty tables. Returns the temporary logins it created.
async function seed(db) {
  const made = [];
  if (!(await db.select('members')).length) {
    let i = 0;
    for (const [username, display_name, type, dept] of MEMBERS) {
      const m = await db.insert('members', { username, display_name, ...ROLES.resolve(type, dept), sort_order: (++i) * 10 });
      const password = genPassword();
      await db.insert('member_credentials', { member_id: m.id, password_hash: hashPassword(password), must_change: true });
      made.push({ username, password });
    }
  }
  if (!(await db.select('projects')).length) {
    let i = 0;
    for (const [title, description, tags] of PROJECTS) await db.insert('projects', { title, description, tags, featured: true, sort_order: (++i) * 10 });
  }
  if (!(await db.select('events')).length) {
    let i = 0;
    for (const [title, type, event_date, start_time, venue, description, capacity, registration_open, team_max, reg_deadline] of EVENTS)
      await db.insert('events', { title, type, event_date, start_time, venue, description, capacity, registration_open, team_max, reg_deadline, sort_order: (++i) * 10 });
  }
  if (!(await db.select('important_dates')).length) for (const [title, date_on, note, kind] of DATES) await db.insert('important_dates', { title, date_on, note, kind });
  if (!(await db.select('announcements')).length) for (const [title, body, link_url, link_label] of NEWS) await db.insert('announcements', { title, body, link_url, link_label });
  const st = await db.select('site_settings', { eq: { key: 'stats' } });
  if (!st.length) await db.insert('site_settings', { key: 'stats', value: { members: 120, events: 24, projects: 18 } });
  return made;
}

module.exports = { seed };
