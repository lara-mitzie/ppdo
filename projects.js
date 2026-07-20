/* =======================================================================
   projects.js — Provincial projects: the projects table, sector filter
   chips, and the admin-only "New Project" toolbar button.

   CRUD wiring mirrors employees.js/visitors.js: loadProjects() plays the
   role of loadEmployees() (fetch -> filter active -> render), calling the
   getProjects() helper that was already sitting unused in api.js — the
   Apps Script backend (Projects.gs) has had full CRUD
   (getProjects/addProject/updateProject/deleteProject/removeProject)
   since before this file was wired up; only the frontend fetch was still
   pending.

   Scope note: this pass makes the table + filter chips read live data so
   the Home dashboard's project-derived stats and charts (see
   updateDashboardProjectStats() in dashboard.js) and the topbar search
   all agree with reality. The "+ Add Project" button is still a
   placeholder — full Add/Edit/Delete forms for Projects are a separate
   follow-up module, the same way Employees/Visitors/Calendar each got
   their own pass before this one.

   Depends on api.js (escapeHtml, getProjects) and dashboard.js
   (applyAdminUI toggles #btnNewProject's visibility; the
   updateDashboardProjectStats()/showDashboardProjectsError() hooks
   defined there are called below so the Home page stays in sync without
   a page refresh).
   ======================================================================= */

/* ---------------- Provincial projects ---------------- */
var projects = [];

var PROJECT_STATUSES = ['ongoing', 'completed', 'planning', 'delayed'];

// Loosely parses a budget value into a plain number, whether the sheet
// stores it as a raw number, a plain numeric string, or a formatted
// string like "₱185M" / "185,000,000". Returns 0 for anything
// unparseable rather than throwing, so one odd row never breaks the
// sum used by the Home dashboard's "Total PDIP allocation" stat.
function parseProjectBudget(v){
  if(typeof v === 'number') return v;
  if(v == null || v === '') return 0;
  var m = String(v).trim().match(/^[₱$\s]*([\d,]+(?:\.\d+)?)\s*(M|B|K)?/i);
  if(!m) return 0;
  var num = parseFloat(m[1].replace(/,/g, ''));
  if(isNaN(num)) return 0;
  var suffix = (m[2] || '').toUpperCase();
  if(suffix === 'B') num *= 1e9;
  else if(suffix === 'M') num *= 1e6;
  else if(suffix === 'K') num *= 1e3;
  return num;
}

// Formats a numeric budget back into the same compact "₱185M" style the
// original mock data used to display, so the table looks the same
// whether the sheet stores a raw number or an already-formatted string.
function formatProjectBudget(v){
  if(typeof v === 'string' && /[₱$]/.test(v)) return v; // already formatted in the sheet — leave it alone
  var n = parseProjectBudget(v);
  if(!n) return '₱0';
  var abs = Math.abs(n);
  if(abs >= 1e9) return '₱' + (n/1e9).toFixed(abs % 1e9 === 0 ? 0 : 1) + 'B';
  if(abs >= 1e6) return '₱' + (n/1e6).toFixed(abs % 1e6 === 0 ? 0 : 1) + 'M';
  if(abs >= 1e3) return '₱' + (n/1e3).toFixed(abs % 1e3 === 0 ? 0 : 1) + 'K';
  return '₱' + n.toLocaleString('en-PH');
}

function projRow(p){
  return '<tr><td>'+escapeHtml(p.name)+'</td><td>'+escapeHtml(p.sector)+'</td><td>'+escapeHtml(p.muni)+'</td><td>'+escapeHtml(p.budgetLabel)+'</td><td><div class="progress"><i style="width:'+p.progress+'%"></i></div></td><td><span class="badge '+p.status+'">'+escapeHtml(p.statusLabel)+'</span></td></tr>';
}

async function loadProjects() {
  try {

    const result = await getProjects();

    if (!result.success) {
      console.error(result.message);
      if (typeof showDashboardProjectsError === 'function') showDashboardProjectsError();
      return;
    }

    projects = result.data
      .filter(p => p.isActive === true || p.isActive === "TRUE")
      .map(p => {

        var status = (p.status || '').toString().trim().toLowerCase();
        if (PROJECT_STATUSES.indexOf(status) === -1) status = 'planning';

        return {

          id: p.projectID,

          name: p.name || '',

          sector: p.sector || 'Unspecified',

          muni: p.municipality || '',

          budgetLabel: formatProjectBudget(p.budget),

          budgetValue: parseProjectBudget(p.budget),

          progress: Math.max(0, Math.min(100, Math.round(Number(p.progress) || 0))),

          status: status,

          statusLabel: status.charAt(0).toUpperCase() + status.slice(1),

          createdAt: p.createdAt || ''

        };

      });

    renderProjects();

  } catch (err) {

    console.error("Failed to load projects:", err);
    if (typeof showDashboardProjectsError === 'function') showDashboardProjectsError();

  }
}

function renderProjects(){
  var activeChip = document.querySelector('#projectFilters .chip.active');
  applyProjectFilter(activeChip ? activeChip.dataset.status : 'All');
  updateProjectFilterCounts();

  // The Home dashboard's project stat cards and both "Program
  // performance" charts are all derived from this same array — no
  // separate fetch, just a hook so they stay in sync the moment this
  // data loads or reloads (mirrors updatePersonnelStat() in
  // employees.js).
  if (typeof updateDashboardProjectStats === 'function') updateDashboardProjectStats();
}

function applyProjectFilter(status){
  var filtered = (!status || status === 'All') ? projects : projects.filter(p => p.status === status);
  document.getElementById('projTable').innerHTML = !projects.length
    ? '<tr><td colspan="6" style="text-align:center; color:var(--ink-soft);">No projects on record yet.</td></tr>'
    : (filtered.length
        ? filtered.map(projRow).join('')
        : '<tr><td colspan="6" style="text-align:center; color:var(--ink-soft);">No projects match this filter.</td></tr>');
}

// Rewrites just the "(NN)" count already inside each chip's label — the
// label text itself (e.g. "Admin (64)") is left exactly as authored;
// only the number is kept live so it never goes stale after a project
// is added, edited, or archived elsewhere.
function updateProjectFilterCounts(){
  document.querySelectorAll('#projectFilters .chip').forEach(function(chip){
    var status = chip.dataset.status;
    var count = (!status || status === 'All') ? projects.length : projects.filter(p => p.status === status).length;
    chip.textContent = /\(\d+\)/.test(chip.textContent)
      ? chip.textContent.replace(/\(\d+\)/, '(' + count + ')')
      : chip.textContent + ' (' + count + ')';
  });
}

/* Project filter chips */
(function(){
  var projectFilters = document.getElementById('projectFilters');
  if(!projectFilters) return;
  projectFilters.addEventListener('click', function(e){
    var chip = e.target.closest('.chip');
    if(!chip || !projectFilters.contains(chip)) return;
    projectFilters.querySelectorAll('.chip').forEach(c=>c.classList.remove('active'));
    chip.classList.add('active');
    applyProjectFilter(chip.dataset.status);
  });
})();

/* Admin-only "+ Add" button (the News admin toolbar buttons are wired in news.js) */
(function(){
  var btnNewProject = document.getElementById('btnNewProject');
  if(btnNewProject) btnNewProject.addEventListener('click', function(){
    alert('Opening new project form…\n(This is a UI/UX concept — no real form is attached.)');
  });
})();

loadProjects();