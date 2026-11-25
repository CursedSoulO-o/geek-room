// Club structure. Three office bearers (no department), heads and members of three departments, and editors.
const OFFICE = ['president', 'vice_president', 'general_secretary'];
const OFFICE_LABEL = { president: 'President', vice_president: 'Vice President', general_secretary: 'General Secretary', editor: 'Editor' };
const DEPTS = ['technical', 'designing', 'social_media'];
const DEPT_LABEL = { technical: 'Technical', designing: 'Designing', social_media: 'Social Media' };
const TYPES = [...OFFICE, 'editor', 'head', 'member'];
const NO_DEPT = [...OFFICE, 'editor'];

// Returns { member_type, department, role } or throws a plain Error with a message for the admin.
function resolve(type, dept) {
  type = String(type || '').trim(); dept = String(dept || '').trim();
  if (!TYPES.includes(type)) throw new Error('Pick a role for this member');
  if (NO_DEPT.includes(type)) return { member_type: type, department: '', role: OFFICE_LABEL[type] };
  if (!DEPTS.includes(dept)) throw new Error('Pick a department');
  return { member_type: type, department: dept, role: `${DEPT_LABEL[dept]} ${type === 'head' ? 'Head' : 'Member'}` };
}
module.exports = { OFFICE, DEPTS, DEPT_LABEL, OFFICE_LABEL, TYPES, NO_DEPT, resolve };
