// Made-up people and events for the ?demo site, used when the private Data/ folder
// isn't on this computer. Every name is invented and every phone number uses 555.
// Don't replace these with real people: this file is public on GitHub.

const P = (first, last, assignment, extra = {}) => ({
  first, last, name: `${first} ${last}`, assignment, church: 'Example Community Church',
  phone: `205-555-01${String(10 + P.n++).padStart(2, '0')}`, email: null, is_team_lead: false, ...extra,
});
P.n = 0;

export const demoLeaders = [
  P('Avery', 'Sample', 'Westlawn Middle', { is_team_lead: true }),
  P('Blake', 'Placeholder', 'Westlawn Middle'),
  P('Casey', 'Testwell', 'Northridge Middle', { is_team_lead: true }),
  P('Drew', 'Mockingbird', 'Northridge Middle'),
  P('Emery', 'Fakename', 'Duncanville Middle', { is_team_lead: true }),
  P('Finley', 'Example', 'Echols Middle', { is_team_lead: true }),
  P('Gray', 'Demo', 'Echols Middle'),
  P('Harper', 'Notreal', 'Hillcrest Middle', { is_team_lead: true }),
  P('Indy', 'Sampleton', 'High School Team', { is_team_lead: true }),
  P('Jules', 'Pretend', 'High School Team'),
  P('Kai', 'Madeup', 'High School Team'),
  P('Logan', 'Stand-in', 'All Schools', { is_team_lead: true, tags: ['Onboarding Team'] }),
  P('Morgan', 'Fictional', 'Small Group', { tags: ['Onboarding Team'] }),
  P('Noel', 'Imaginary', 'Weds Hang Out'),
  P('Oakley', 'Testcase', 'TBD'),
];

const E = (date, title, category, schools, extra = {}) => ({
  date, title, category, schools: schools.join('|'), district: null, time: null, location: null, note: null, source: null, ...extra,
});
export const demoEvents = [
  E('2027-01-18', 'No school: MLK Day (demo)', 'No School',
    ['Westlawn Middle', 'Northridge Middle', 'Central High', 'Northridge High', 'Duncanville Middle', 'Echols Middle', 'Hillcrest Middle', 'Hillcrest High', 'Tuscaloosa County High']),
  E('2027-01-22', 'Basketball vs Example Prep (demo)', 'Basketball', ['Central High'], { time: '6:00 PM', location: 'Central High (home)' }),
  E('2027-01-29', 'Early release (demo)', 'Half Day / Early Release', ['Westlawn Middle', 'Northridge Middle']),
  E('2027-02-05', 'Basketball at Sample County (demo)', 'Basketball', ['Hillcrest High'], { time: '7:00 PM', location: 'Sample County High (away)' }),
  E('2027-02-12', 'E-learning day (demo)', 'E-Learning Day', ['Duncanville Middle', 'Echols Middle', 'Hillcrest Middle', 'Hillcrest High', 'Tuscaloosa County High']),
  E('2027-02-15', 'No school: Presidents Day (demo)', 'No School',
    ['Westlawn Middle', 'Northridge Middle', 'Central High', 'Northridge High']),
  E('2027-02-26', 'Spring pep rally (demo)', 'School Calendar', ['Northridge High'], { time: '2:00 PM' }),
  E('2027-03-15', 'Spring break (demo)', 'No School',
    ['Westlawn Middle', 'Northridge Middle', 'Central High', 'Northridge High', 'Duncanville Middle', 'Echols Middle', 'Hillcrest Middle', 'Hillcrest High', 'Tuscaloosa County High'],
    { end: '2027-03-19' }),
  E('2027-04-09', 'Band concert (demo)', 'School Calendar', ['Echols Middle'], { time: '6:30 PM', location: 'Echols Middle gym' }),
  E('2027-05-27', 'Last day for students (demo)', 'School Calendar',
    ['Westlawn Middle', 'Northridge Middle', 'Central High', 'Northridge High', 'Duncanville Middle', 'Echols Middle', 'Hillcrest Middle', 'Hillcrest High', 'Tuscaloosa County High']),
];

const Q = (name, stage, extra = {}) => ({
  name, phone: `205-555-02${String(10 + Q.n++).padStart(2, '0')}`, church: 'Example Community Church', referred_by: 'Avery Sample',
  year: 'Soph', has_car: true, hometown: 'Sampleville', rating: 3, site_interest: 'Westlawn Middle',
  points_of_contact: ['Avery'], next_step: 'Follow up', stage, notes: 'Made-up prospect for the demo.', ...extra,
});
Q.n = 0;
export const demoPipeline = [
  Q('Parker Prospect', 'Not Sent'),
  Q('Quinn Hopeful', 'Sent App', { site_interest: 'Echols Middle', points_of_contact: ['Finley'] }),
  Q('Riley Maybe', 'Application Review', { year: 'Junior', has_car: false }),
  Q('Sage Pending', 'Background Check', { site_interest: 'High School Team', points_of_contact: ['Indy'] }),
  Q('Tatum Soon', 'Prerequisites', { year: 'Freshmen' }),
  Q('Umi Almost', 'Final Decision', { points_of_contact: ['Logan', 'Casey'] }),
];
export const demoHolding = [
  Q('Vale Later', 'Sent App', { list: 'Next Semester', reason: 'Busy this semester (demo)', source_tab: 'Demo' }),
  Q('Wren Someday', 'Not Sent', { list: 'Keep in Mind', reason: 'Moving back next year (demo)', source_tab: 'Demo' }),
];

// A few scheduled events, some with leaders assigned. Leaders are named, not ids,
// because ids are made when the demo is built.
export const demoVisits = [
  { type: 'Club', school: 'Westlawn Middle', date: '2027-01-12', time: '15:30', end_time: '16:30', leaders: ['Avery Sample', 'Blake Placeholder'] },
  { type: 'Lunch Room Visit', school: 'Northridge Middle', date: '2027-01-14', time: '11:15', end_time: '12:00', leaders: ['Casey Testwell'] },
  { type: 'Hang Out', school: 'Weds Hang Out', date: '2027-01-20', time: '19:00', end_time: '21:00', leaders: ['Noel Imaginary', 'Logan Stand-in'] },
  { type: 'Cookie Run', school: 'Echols Middle', date: '2027-01-26', time: '14:00', leaders: [] },
  { type: 'Club', school: 'Central High', date: '2027-02-02', time: '15:45', end_time: '16:45', leaders: ['Indy Sampleton', 'Jules Pretend'], notes: 'Made-up demo event' },
];
