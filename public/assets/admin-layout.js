// No-code Home Page Layout & Template Builder for /admin.
// Supports smooth drag-and-drop + button reordering, show/hide, light/dark toggle,
// hero editing, home-screen project curation, and 6 safe custom section templates.
(() => {
  const { h, api, toast, modal, confirmBox } = GRP;

  const NEW_DATA = {
    cta: () => ({ label: 'Callout', heading: 'Ready to build?', subheading: 'Join us', theme: 'dark', data: { body: 'Applications are open for designers, developers, and tinkerers.', btnLabel: 'Get in touch', btnUrl: '#contact', btn2Label: '', btn2Url: '' } }),
    cards: () => ({ label: 'Highlights', heading: 'What we', subheading: 'ship', theme: 'light', data: { cols: 3, items: [
      { tag: 'Track', title: 'Rapid Prototypes', body: 'Idea to deployed demo in one weekend.', linkLabel: '', linkUrl: '' },
      { tag: 'Community', title: 'Design Crits', body: 'Honest feedback sessions every week.', linkLabel: '', linkUrl: '' },
      { tag: 'Events', title: 'Build Nights', body: 'Late-night shipping sprints with the room.', linkLabel: '', linkUrl: '' },
    ] } }),
    split: () => ({ label: 'Spotlight', heading: 'Made in', subheading: 'the room', theme: 'dark', data: { body: 'Tell a story, spotlight a hackathon win, or introduce a flagship initiative.', image: '', alt: '', side: 'right', btnLabel: 'Learn more', btnUrl: '#contact' } }),
    stats: () => ({ label: 'Numbers', heading: 'By the', subheading: 'numbers', theme: 'light', data: { items: [
      { value: '48h', label: 'Sprint length' },
      { value: '12+', label: 'Live demos' },
      { value: '100%', label: 'Student built' },
    ] } }),
    faq: () => ({ label: 'FAQ', heading: 'Quick', subheading: 'answers', theme: 'dark', data: { items: [
      { q: 'Who can join Geek Room?', a: 'Any student who likes building, designing, or tinkering—no prior experience required.' },
      { q: 'How do I submit a project?', a: 'Sign in to your member panel and add your project for review.' },
    ] } }),
    embed: () => ({ label: 'Showcase', heading: 'Watch the', subheading: 'recap', theme: 'light', data: { body: 'Add any HTTPS embed URL (such as a YouTube embed link or public form).', url: '', height: 440 } }),
  };

  function openDrawer(title, bodyNodes, onClose) {
    const ov = h('div', { class: 'ov' });
    const dr = h('div', { class: 'drawer wide', role: 'dialog', 'aria-label': title });
    const close = () => { ov.classList.remove('on'); dr.classList.remove('on'); setTimeout(() => { ov.remove(); dr.remove(); if (onClose) onClose(); }, 220); };
    ov.addEventListener('click', close);
    dr.append(h('div', { class: 'head', style: 'margin-bottom:1rem' }, h('h2', {}, title), h('button', { class: 'btn sm', onclick: close }, 'Done')), ...bodyNodes);
    document.body.append(ov, dr);
    requestAnimationFrame(() => { ov.classList.add('on'); dr.classList.add('on'); });
    return close;
  }

  const fld = (label, el, hint) => h('label', { class: 'f' }, h('span', {}, label), el, hint ? h('small', {}, hint) : null);

  function view() {
    const root = h('div', { class: 'ly-root' }, h('p', { class: 'muted' }, 'Loading layout builder…'));
    let state = { layout: null, templates: [], projects: [], history: [], hasDraft: false, dirty: false, saving: false };

    const markDirty = () => {
      state.dirty = true;
      const b = root.querySelector('.ly-dirty');
      if (b) b.style.display = '';
      const sb = root.querySelector('.ly-save');
      if (sb) sb.classList.add('pri');
    };

    const saveLayout = async () => {
      if (state.saving) return;
      state.saving = true;
      try {
        const res = await api('/api/admin/layout', { method: 'PUT', body: state.layout });
        state.layout = res.layout;
        state.dirty = false;
        toast('Layout saved & live');
        draw();
      } catch (e) { toast(e.message, true); }
      finally { state.saving = false; }
    };

    const saveProjects = async (silent) => {
      try {
        await api('/api/admin/layout/projects', {
          method: 'PUT',
          body: { items: state.projects.map((p) => ({ id: p.id, featured: !!p.featured })) },
        });
        if (!silent) toast('Home projects updated');
      } catch (e) { toast(e.message, true); }
    };

    const resetLayout = async () => {
      if (!(await confirmBox('Reset home layout?', 'This restores the default Geek Room section order, text, and themes. Custom sections will be removed.', 'Reset layout'))) return;
      try {
        const res = await api('/api/admin/layout/reset', { method: 'POST', body: {} });
        state.layout = res.layout;
        state.dirty = false;
        toast('Reset to default layout');
        draw();
      } catch (e) { toast(e.message, true); }
    };

    const moveItem = (arr, from, to) => {
      if (to < 0 || to >= arr.length || from === to) return;
      const [it] = arr.splice(from, 1);
      arr.splice(to, 0, it);
    };

    const previewMock = (type) => {
      if (type === 'cta') {
        return h('div', { class: 'ly-mk' },
          h('div', { class: 'ly-mk-sh' }, h('span', {}, '06'), h('em', {}, 'CALLOUT'), h('i')),
          h('div', { class: 'ly-mk-h' }, 'BUILD ', h('span', { class: 'out' }, 'WITH US')),
          h('div', { class: 'ly-mk-p' }, 'Ship something real with designers, devs, and makers this weekend.'),
          h('div', { class: 'ly-mk-btns' },
            h('span', { class: 'ly-mk-btn' }, 'REGISTER NOW'),
            h('span', { class: 'ly-mk-btn ghost' }, 'LEARN MORE')
          )
        );
      }
      if (type === 'cards') {
        const card = (tag, title, lines) => h('div', { class: 'ly-mk-card' },
          h('span', { class: 'ly-mk-tag' }, tag),
          h('b', {}, title),
          h('i', { class: 'ly-mk-ln' }),
          lines ? h('i', { class: 'ly-mk-ln short' }) : null,
          h('small', {}, 'OPEN ↗')
        );
        return h('div', { class: 'ly-mk' },
          h('div', { class: 'ly-mk-sh' }, h('span', {}, '06'), h('em', {}, 'HIGHLIGHTS'), h('i')),
          h('div', { class: 'ly-mk-h sm' }, 'WHAT WE DO'),
          h('div', { class: 'ly-mk-grid3' },
            card('TRACK', 'Web Dev', true),
            card('LAB', 'AI / ML', true),
            card('SHIP', 'Design', true)
          )
        );
      }
      if (type === 'split') {
        return h('div', { class: 'ly-mk' },
          h('div', { class: 'ly-mk-sh' }, h('span', {}, '06'), h('em', {}, 'FEATURE'), h('i')),
          h('div', { class: 'ly-mk-split' },
            h('div', { class: 'ly-mk-spt' },
              h('div', { class: 'ly-mk-h sm' }, 'OUR ', h('span', { class: 'out' }, 'STORY')),
              h('div', { class: 'ly-mk-p' }, 'Editorial copy paired cleanly with a sharp framed visual.'),
              h('span', { class: 'ly-mk-btn' }, 'EXPLORE')
            ),
            h('div', { class: 'ly-mk-img' },
              h('span', {}, '</>'),
              h('small', {}, 'IMAGE')
            )
          )
        );
      }
      if (type === 'stats') {
        const st = (n, lbl) => h('div', { class: 'ly-mk-st' }, h('b', {}, n), h('span', {}, lbl));
        return h('div', { class: 'ly-mk light' },
          h('div', { class: 'ly-mk-sh' }, h('span', {}, '06'), h('em', {}, 'IMPACT'), h('i')),
          h('div', { class: 'ly-mk-h sm' }, 'BY THE NUMBERS'),
          h('div', { class: 'ly-mk-srow' },
            st('50+', 'PROJECTS'),
            st('12+', 'EVENTS'),
            st('3K+', 'HOURS')
          )
        );
      }
      if (type === 'faq') {
        return h('div', { class: 'ly-mk' },
          h('div', { class: 'ly-mk-sh' }, h('span', {}, '06'), h('em', {}, 'FAQ'), h('i')),
          h('div', { class: 'ly-mk-h sm' }, 'QUESTIONS'),
          h('div', { class: 'ly-mk-faq' },
            h('div', { class: 'ly-mk-fqi open' },
              h('b', {}, 'How do I join?', h('span', {}, '−')),
              h('p', {}, 'Show up to our Friday room session or submit the form.')
            ),
            h('div', { class: 'ly-mk-fqi' }, h('b', {}, 'Do I need experience?', h('span', {}, '+'))),
            h('div', { class: 'ly-mk-fqi' }, h('b', {}, 'Are events free?', h('span', {}, '+')))
          )
        );
      }
      return h('div', { class: 'ly-mk' },
        h('div', { class: 'ly-mk-sh' }, h('span', {}, '06'), h('em', {}, 'EMBED'), h('i')),
        h('div', { class: 'ly-mk-h sm' }, 'DEMO ', h('span', { class: 'out' }, 'REEL')),
        h('div', { class: 'ly-mk-emb' },
          h('div', { class: 'ly-mk-emb-bar' }, h('i'), h('i'), h('i'), h('span', {}, 'https://…')),
          h('div', { class: 'ly-mk-emb-body' },
            h('div', { class: 'ly-mk-play' }, '▶'),
            h('small', {}, 'LIVE HTTPS EMBED')
          )
        )
      );
    };

    const pickTemplate = () => {
      modal((close) => {
        let activeType = null;
        const pvLabel = h('span', { class: 'ly-pv-lab' }, 'HOVER A BLOCK TO PREVIEW');
        const pvDesc = h('p', { class: 'ly-pv-desc' }, 'Move over any option on the left to see how it looks on your page.');
        const pvStage = h('div', { class: 'ly-pv-stage' },
          h('div', { class: 'ly-pv-empty' }, 'LIVE EXAMPLE APPEARS HERE')
        );
        const pvPanel = h('aside', { class: 'ly-pv', 'aria-live': 'polite' },
          h('div', { class: 'ly-pv-top' }, pvLabel, h('span', { class: 'ly-pv-badge' }, 'EXAMPLE')),
          pvStage,
          pvDesc
        );
        const wrap = h('div', { class: 'ly-pick-wrap' });

        const showPreview = (t) => {
          if (activeType === t.type) return;
          activeType = t.type;
          wrap.classList.add('has-pv');
          pvPanel.classList.add('on');
          const m = wrap.closest('.modal');
          if (m) m.classList.add('ly-wide-modal');
          pvLabel.textContent = t.name;
          pvDesc.textContent = t.desc;
          pvStage.innerHTML = '';
          pvStage.appendChild(previewMock(t.type));
        };

        const grid = h('div', { class: 'ly-tpls' }, state.templates.map((t) =>
          h('button', {
            type: 'button',
            class: 'ly-tpl',
            onmouseenter: () => showPreview(t),
            onfocus: () => showPreview(t),
            onclick: () => {
              const base = NEW_DATA[t.type]();
              const id = 'sec-' + t.type + '-' + Math.random().toString(36).slice(2, 6);
              const sec = { id, kind: 'custom', type: t.type, enabled: true, showInNav: false, ...base };
              const ci = state.layout.sections.findIndex((s) => s.id === 'contact');
              if (ci >= 0) state.layout.sections.splice(ci, 0, sec);
              else state.layout.sections.push(sec);
              close();
              markDirty();
              draw();
              editSection(sec);
            }
          }, h('b', {}, t.name), h('span', {}, t.desc))
        ));

        wrap.appendChild(h('div', { class: 'ly-pick-left' },
          h('h2', { style: 'margin-bottom:.4rem' }, 'Add a section'),
          h('p', { class: 'muted', style: 'margin-top:0' }, 'Pick a safe, pre-styled block. Hover any tile to preview how it renders.'),
          grid,
          h('div', { class: 'row', style: 'margin-top:1rem' }, h('button', { class: 'btn', onclick: close }, 'Cancel'))
        ));
        wrap.appendChild(pvPanel);
        return [wrap];
      });
    };

    const editSection = (sec) => {
      const box = h('div');
      const rebuild = () => {
        const nodes = [
          h('div', { class: 'grid2' },
            fld('Eyebrow / Nav label', h('input', { type: 'text', value: sec.label, maxlength: 32, oninput: (e) => { sec.label = e.target.value; markDirty(); } })),
            fld('Theme', (() => {
              const sel = h('select', { onchange: (e) => { sec.theme = e.target.value; markDirty(); } },
                h('option', { value: 'dark', selected: sec.theme === 'dark' }, 'Dark'),
                h('option', { value: 'light', selected: sec.theme === 'light' }, 'Light'));
              return sel;
            })())),
          fld('Main heading', h('input', { type: 'text', value: sec.heading, maxlength: 80, oninput: (e) => { sec.heading = e.target.value; markDirty(); } })),
          fld('Second line (outlined accent)', h('input', { type: 'text', value: sec.subheading || '', maxlength: 80, oninput: (e) => { sec.subheading = e.target.value; markDirty(); } })),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!sec.showInNav, onchange: (e) => { sec.showInNav = e.target.checked; markDirty(); } }), 'Show link in top navigation bar'),
        ];

        const d = sec.data || (sec.data = {});

        // Built-in section-specific editors
        if (sec.kind === 'builtin' && sec.id === 'about') {
          nodes.push(fld('About statement', (() => {
            const ta = h('textarea', { rows: 3, maxlength: 360, oninput: (e) => { d.body = e.target.value; markDirty(); } });
            ta.value = d.body || '';
            return ta;
          })()));
        } else if (sec.kind === 'builtin' && sec.id === 'contact') {
          nodes.push(fld('Contact email', h('input', { type: 'text', value: d.email || '', maxlength: 120, oninput: (e) => { d.email = e.target.value; markDirty(); } })));
        } else if (sec.kind === 'builtin' && sec.id === 'learning') {
          d.tracks = d.tracks || [];
          nodes.push(h('div', { class: 'head', style: 'margin:.6rem 0' }, h('span', { class: 'muted' }, 'LEARNING TRACKS'),
            h('button', { class: 'btn sm', type: 'button', onclick: () => { d.tracks.push({ level: 'Beginner', title: 'New track', body: '' }); markDirty(); rebuild(); } }, '+ Add track')));
          d.tracks.forEach((tr, idx) => {
            nodes.push(h('div', { class: 'ly-subcard' },
              h('div', { class: 'grid2' },
                fld('Level', h('input', { type: 'text', value: tr.level || '', oninput: (e) => { tr.level = e.target.value; markDirty(); } })),
                fld('Title', h('input', { type: 'text', value: tr.title || '', oninput: (e) => { tr.title = e.target.value; markDirty(); } }))),
              fld('Description', h('input', { type: 'text', value: tr.body || '', oninput: (e) => { tr.body = e.target.value; markDirty(); } })),
              h('button', { class: 'btn sm dng', type: 'button', onclick: () => { d.tracks.splice(idx, 1); markDirty(); rebuild(); } }, 'Remove track')));
          });
        }

        // Custom template editors
        if (sec.kind === 'custom' && sec.type === 'cta') {
          nodes.push(fld('Body text', (() => { const ta = h('textarea', { rows: 3, maxlength: 500, oninput: (e) => { d.body = e.target.value; markDirty(); } }); ta.value = d.body || ''; return ta; })()));
          nodes.push(h('div', { class: 'grid2' },
            fld('Button 1 label', h('input', { type: 'text', value: d.btnLabel || '', oninput: (e) => { d.btnLabel = e.target.value; markDirty(); } })),
            fld('Button 1 URL', h('input', { type: 'text', value: d.btnUrl || '', placeholder: '#contact or https://…', oninput: (e) => { d.btnUrl = e.target.value; markDirty(); } }))));
          nodes.push(h('div', { class: 'grid2' },
            fld('Button 2 label (optional)', h('input', { type: 'text', value: d.btn2Label || '', oninput: (e) => { d.btn2Label = e.target.value; markDirty(); } })),
            fld('Button 2 URL', h('input', { type: 'text', value: d.btn2Url || '', placeholder: 'https://…', oninput: (e) => { d.btn2Url = e.target.value; markDirty(); } }))));
        } else if (sec.kind === 'custom' && sec.type === 'split') {
          nodes.push(fld('Body text', (() => { const ta = h('textarea', { rows: 4, maxlength: 700, oninput: (e) => { d.body = e.target.value; markDirty(); } }); ta.value = d.body || ''; return ta; })()));
          nodes.push(h('div', { class: 'grid2' },
            fld('Image URL', h('input', { type: 'text', value: d.image || '', placeholder: 'https://… or /media/…', oninput: (e) => { d.image = e.target.value; markDirty(); } })),
            fld('Image side', h('select', { onchange: (e) => { d.side = e.target.value; markDirty(); } },
              h('option', { value: 'right', selected: d.side !== 'left' }, 'Right'),
              h('option', { value: 'left', selected: d.side === 'left' }, 'Left')))));
          nodes.push(h('div', { class: 'grid2' },
            fld('Button label (optional)', h('input', { type: 'text', value: d.btnLabel || '', oninput: (e) => { d.btnLabel = e.target.value; markDirty(); } })),
            fld('Button URL', h('input', { type: 'text', value: d.btnUrl || '', oninput: (e) => { d.btnUrl = e.target.value; markDirty(); } }))));
        } else if (sec.kind === 'custom' && sec.type === 'embed') {
          nodes.push(fld('Short caption', h('input', { type: 'text', value: d.body || '', oninput: (e) => { d.body = e.target.value; markDirty(); } })));
          nodes.push(fld('HTTPS Embed URL', h('input', { type: 'url', value: d.url || '', placeholder: 'https://www.youtube.com/embed/…', oninput: (e) => { d.url = e.target.value; markDirty(); } }), 'Must start with https://'));
          nodes.push(fld('Frame height (px)', h('input', { type: 'number', min: 240, max: 820, value: d.height || 460, oninput: (e) => { d.height = +e.target.value || 460; markDirty(); } })));
        } else if (sec.kind === 'custom' && sec.type === 'cards') {
          d.items = d.items || [];
          nodes.push(fld('Columns (desktop)', h('select', { onchange: (e) => { d.cols = +e.target.value; markDirty(); } },
            [2, 3, 4].map((n) => h('option', { value: String(n), selected: (d.cols || 3) === n }, `${n} columns`)))));
          nodes.push(h('div', { class: 'head', style: 'margin:.4rem 0' }, h('span', { class: 'muted' }, 'CARDS'),
            h('button', { class: 'btn sm', type: 'button', onclick: () => { d.items.push({ tag: '', title: 'New card', body: '', linkLabel: '', linkUrl: '' }); markDirty(); rebuild(); } }, '+ Add card')));
          d.items.forEach((it, idx) => {
            nodes.push(h('div', { class: 'ly-subcard' },
              h('div', { class: 'grid2' },
                fld('Tag', h('input', { type: 'text', value: it.tag || '', oninput: (e) => { it.tag = e.target.value; markDirty(); } })),
                fld('Title', h('input', { type: 'text', value: it.title || '', oninput: (e) => { it.title = e.target.value; markDirty(); } }))),
              fld('Body', h('input', { type: 'text', value: it.body || '', oninput: (e) => { it.body = e.target.value; markDirty(); } })),
              h('div', { class: 'grid2' },
                fld('Link label', h('input', { type: 'text', value: it.linkLabel || '', oninput: (e) => { it.linkLabel = e.target.value; markDirty(); } })),
                fld('Link URL', h('input', { type: 'text', value: it.linkUrl || '', oninput: (e) => { it.linkUrl = e.target.value; markDirty(); } }))),
              h('button', { class: 'btn sm dng', type: 'button', onclick: () => { d.items.splice(idx, 1); markDirty(); rebuild(); } }, 'Remove card')));
          });
        } else if (sec.kind === 'custom' && sec.type === 'stats') {
          d.items = d.items || [];
          nodes.push(h('div', { class: 'head', style: 'margin:.4rem 0' }, h('span', { class: 'muted' }, 'METRICS'),
            h('button', { class: 'btn sm', type: 'button', onclick: () => { d.items.push({ value: '0', label: 'Metric' }); markDirty(); rebuild(); } }, '+ Add stat')));
          d.items.forEach((it, idx) => {
            nodes.push(h('div', { class: 'ly-subcard' },
              h('div', { class: 'grid2' },
                fld('Value', h('input', { type: 'text', value: it.value || '', oninput: (e) => { it.value = e.target.value; markDirty(); } })),
                fld('Label', h('input', { type: 'text', value: it.label || '', oninput: (e) => { it.label = e.target.value; markDirty(); } }))),
              h('button', { class: 'btn sm dng', type: 'button', onclick: () => { d.items.splice(idx, 1); markDirty(); rebuild(); } }, 'Remove')));
          });
        } else if (sec.kind === 'custom' && sec.type === 'faq') {
          d.items = d.items || [];
          nodes.push(h('div', { class: 'head', style: 'margin:.4rem 0' }, h('span', { class: 'muted' }, 'QUESTIONS'),
            h('button', { class: 'btn sm', type: 'button', onclick: () => { d.items.push({ q: 'New question?', a: '' }); markDirty(); rebuild(); } }, '+ Add Q&A')));
          d.items.forEach((it, idx) => {
            nodes.push(h('div', { class: 'ly-subcard' },
              fld('Question', h('input', { type: 'text', value: it.q || '', oninput: (e) => { it.q = e.target.value; markDirty(); } })),
              fld('Answer', (() => { const ta = h('textarea', { rows: 2, oninput: (e) => { it.a = e.target.value; markDirty(); } }); ta.value = it.a || ''; return ta; })()),
              h('button', { class: 'btn sm dng', type: 'button', onclick: () => { d.items.splice(idx, 1); markDirty(); rebuild(); } }, 'Remove')));
          });
        }

        box.replaceChildren(...nodes);
      };
      rebuild();
      openDrawer(`Edit · ${sec.label}`, [box], () => draw());
    };

    const drawList = (items, container, { onReorder, renderRow }) => {
      let dragIdx = -1;
      items.forEach((item, idx) => {
        const row = renderRow(item, idx);
        row.setAttribute('draggable', 'true');
        row.addEventListener('dragstart', (e) => {
          dragIdx = idx;
          row.classList.add('dragging');
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('text/plain', String(idx)); } catch {}
        });
        row.addEventListener('dragend', () => {
          dragIdx = -1;
          row.classList.remove('dragging');
          container.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
        });
        row.addEventListener('dragover', (e) => {
          e.preventDefault();
          if (dragIdx !== -1 && dragIdx !== idx) row.classList.add('over');
        });
        row.addEventListener('dragleave', () => row.classList.remove('over'));
        row.addEventListener('drop', (e) => {
          e.preventDefault();
          row.classList.remove('over');
          if (dragIdx === -1 || dragIdx === idx) return;
          moveItem(items, dragIdx, idx);
          onReorder();
        });
        container.append(row);
      });
    };

    const draw = () => {
      const L = state.layout;
      if (!L) return;

      // Top action bar
      const topBar = h('div', { class: 'ly-bar' },
        h('div', { class: 'row' },
          h('h2', {}, 'Page Layout'),
          h('span', { class: 'pill ly-dirty', style: state.dirty ? 'color:var(--or);border-color:var(--or)' : 'display:none' }, 'Unsaved changes')),
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', onclick: pickTemplate }, '+ Add section'),
          h('a', { class: 'btn sm', href: '/', target: '_blank', rel: 'noopener' }, 'Preview ↗'),
          h('button', { class: 'btn sm dng', type: 'button', onclick: resetLayout }, 'Reset'),
          h('button', { class: 'btn sm ly-save' + (state.dirty ? ' pri' : ''), type: 'button', onclick: saveLayout }, 'Save layout')));

      // Hero editor
      const heroCard = h('div', { class: 'card', style: 'margin-bottom:1.2rem' },
        h('div', { class: 'head', style: 'margin-bottom:.6rem' },
          h('span', { style: 'font:800 .78rem var(--d);letter-spacing:.1em;text-transform:uppercase;color:var(--tq)' }, '01 · Hero (Fixed 3D Top)'),
          h('span', { class: 'muted', style: 'font-size:.72rem' }, 'Headline & intro text')),
        h('div', { class: 'grid2' },
          fld('Line 1', h('input', { type: 'text', value: L.hero.line1, maxlength: 18, oninput: (e) => { L.hero.line1 = e.target.value; markDirty(); } })),
          fld('Line 2', h('input', { type: 'text', value: L.hero.line2, maxlength: 18, oninput: (e) => { L.hero.line2 = e.target.value; markDirty(); } }))),
        fld('Tagline', h('input', { type: 'text', value: L.hero.lede, maxlength: 220, oninput: (e) => { L.hero.lede = e.target.value; markDirty(); } })));

      // Global Site Copy & Branding editor
      const C = L.copy || (L.copy = {});
      const copyCard = h('details', { class: 'card', style: 'margin-bottom:1.2rem' },
        h('summary', { style: 'cursor:pointer;font:800 .78rem var(--d);letter-spacing:.1em;text-transform:uppercase;color:var(--paper);list-style:none;display:flex;justify-content:space-between;align-items:center' },
          h('span', {}, 'Site-wide Text & Branding (Logo, Ticker, Form, Footer)'),
          h('span', { class: 'muted', style: 'font:700 .66rem var(--m)' }, 'CLICK TO EDIT')),
        h('div', { style: 'margin-top:1rem' },
          h('div', { class: 'grid2' },
            fld('Top-left brand & tab title', h('input', { type: 'text', value: C.brand || '', maxlength: 40, oninput: (e) => { C.brand = e.target.value; markDirty(); } })),
            fld('Loading screen text', h('input', { type: 'text', value: C.boot || '', maxlength: 80, oninput: (e) => { C.boot = e.target.value; markDirty(); } }))),
          fld('Scrolling ticker words (comma-separated)', h('input', { type: 'text', value: C.marquee || '', maxlength: 300, oninput: (e) => { C.marquee = e.target.value; markDirty(); } })),
          h('div', { class: 'grid2' },
            fld('Community circle badge text', h('input', { type: 'text', value: C.joinRing || '', maxlength: 40, oninput: (e) => { C.joinRing = e.target.value; markDirty(); } })),
            fld('Contact submit button', h('input', { type: 'text', value: C.contactButton || '', maxlength: 48, oninput: (e) => { C.contactButton = e.target.value; markDirty(); } }))),
          fld('Contact message placeholder', h('input', { type: 'text', value: C.contactPlaceholder || '', maxlength: 120, oninput: (e) => { C.contactPlaceholder = e.target.value; markDirty(); } })),
          h('div', { class: 'grid2' },
            fld('Footer copyright line', h('input', { type: 'text', value: C.footerText || '', maxlength: 120, oninput: (e) => { C.footerText = e.target.value; markDirty(); } })),
            fld('Footer member link text', h('input', { type: 'text', value: C.footerMemberLink || '', maxlength: 40, oninput: (e) => { C.footerMemberLink = e.target.value; markDirty(); } }))),
          fld('Footer back-to-top text', h('input', { type: 'text', value: C.footerBackTop || '', maxlength: 40, oninput: (e) => { C.footerBackTop = e.target.value; markDirty(); } })),
          h('small', { class: 'muted' }, 'Hero event card & news ticker pull live from Events / News. Assistant chat button label is in Admin → Assistant.')));

      // Section list (drag & drop + up/down)
      let visNum = 2;
      const secList = h('div', { class: 'ly-list' });
      drawList(L.sections, secList, {
        onReorder: () => { markDirty(); draw(); },
        renderRow: (s, idx) => {
          const badgeNum = s.enabled ? String(visNum++).padStart(2, '0') : '—';
          const tag = s.kind === 'custom' ? s.type.toUpperCase() : 'BUILT-IN';
          return h('div', { class: 'ly-item' + (s.enabled ? '' : ' off') },
            h('span', { class: 'ly-drag', title: 'Drag to reorder' }, '⋮⋮'),
            h('span', { class: 'ly-num' }, badgeNum),
            h('div', { class: 'ly-meta' },
              h('div', { class: 'ly-title' }, h('b', {}, s.label), ' ', h('span', { class: 'pill ' + (s.kind === 'custom' ? 'on' : 'off'), style: 'font-size:.58rem' }, tag)),
              h('small', { class: 'muted' }, [s.heading, s.subheading].filter(Boolean).join(' · ') || 'No heading')),
            h('div', { class: 'ly-ctrls' },
              h('button', { class: 'btn sm', type: 'button', title: 'Toggle light/dark', onclick: () => { s.theme = s.theme === 'light' ? 'dark' : 'light'; markDirty(); draw(); } }, s.theme === 'light' ? 'Light' : 'Dark'),
              h('button', { class: 'btn sm' + (s.enabled ? ' ok' : ''), type: 'button', title: 'Show or hide section', onclick: () => { s.enabled = !s.enabled; markDirty(); draw(); } }, s.enabled ? 'Visible' : 'Hidden'),
              h('button', { class: 'btn sm', type: 'button', disabled: idx === 0, onclick: () => { moveItem(L.sections, idx, idx - 1); markDirty(); draw(); } }, '↑'),
              h('button', { class: 'btn sm', type: 'button', disabled: idx === L.sections.length - 1, onclick: () => { moveItem(L.sections, idx, idx + 1); markDirty(); draw(); } }, '↓'),
              h('button', { class: 'btn sm', type: 'button', onclick: () => editSection(s) }, 'Edit'),
              s.kind === 'custom' ? h('button', { class: 'btn sm', type: 'button', title: 'Duplicate', onclick: () => {
                const copy = JSON.parse(JSON.stringify(s));
                copy.id = 'sec-' + s.type + '-' + Math.random().toString(36).slice(2, 6);
                copy.label = (s.label + ' copy').slice(0, 32);
                L.sections.splice(idx + 1, 0, copy);
                markDirty(); draw();
              } }, 'Dup') : null,
              s.kind === 'custom' ? h('button', { class: 'btn sm dng', type: 'button', onclick: () => {
                L.sections.splice(idx, 1); markDirty(); draw();
              } }, '×') : null));
        },
      });

      // Home Projects Picker (drag/drop + instant save)
      const projList = h('div', { class: 'ly-list' });
      const featuredCount = state.projects.filter((p) => p.featured).length;
      if (state.projects.length) {
        drawList(state.projects, projList, {
          onReorder: () => { saveProjects(false); draw(); },
          renderRow: (p, idx) => h('div', { class: 'ly-item' + (p.featured ? '' : ' off') },
            h('span', { class: 'ly-drag', title: 'Drag to reorder' }, '⋮⋮'),
            p.image_url ? h('img', { class: 'thumb', src: p.image_url, alt: '', style: 'width:52px;height:36px' }) : h('span', { class: 'ly-num' }, String(idx + 1).padStart(2, '0')),
            h('div', { class: 'ly-meta' },
              h('div', { class: 'ly-title' }, h('b', {}, p.title)),
              h('small', { class: 'muted' }, (p.tags || []).join(' · ') || 'Project')),
            h('div', { class: 'ly-ctrls' },
              h('button', { class: 'btn sm', type: 'button', disabled: idx === 0, onclick: () => { moveItem(state.projects, idx, idx - 1); saveProjects(false); draw(); } }, '↑'),
              h('button', { class: 'btn sm', type: 'button', disabled: idx === state.projects.length - 1, onclick: () => { moveItem(state.projects, idx, idx + 1); saveProjects(false); draw(); } }, '↓'),
              h('button', { class: 'btn sm' + (p.featured ? ' pri' : ''), type: 'button', onclick: () => { p.featured = !p.featured; saveProjects(false); draw(); } }, p.featured ? 'On home ✓' : 'Hidden'))),
        });
      } else {
        projList.append(h('div', { class: 'card empty' }, 'No published projects yet.'));
      }

      // Amber banner if an unpublished draft exists from the on-page live editor
      const draftBanner = state.hasDraft
        ? h('div', { class: 'card', style: 'margin-bottom:1.1rem;border-color:var(--or);background:rgba(255,90,42,.08);display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap' },
            h('div', {},
              h('b', { style: 'color:var(--or);letter-spacing:.08em;text-transform:uppercase;font-size:.78rem' }, 'Unpublished draft on /'),
              h('div', { class: 'muted', style: 'font-size:.74rem;margin-top:.2rem' }, 'Edits made with the on-page live editor are saved as a draft. Publish or discard them before overwriting from this tab.')),
            h('div', { class: 'row' },
              h('a', { class: 'btn sm', href: '/?preview=draft', target: '_blank', rel: 'noopener' }, 'Preview draft ↗'),
              h('button', { class: 'btn sm pri', type: 'button', onclick: async () => {
                try {
                  const res = await api('/api/admin/layout/publish', { method: 'POST', body: {} });
                  state.layout = res.layout;
                  state.hasDraft = false;
                  state.dirty = false;
                  toast('Draft published live');
                  await reloadMeta();
                  draw();
                } catch (e) { toast(e.message, true); }
              } }, 'Publish draft'),
              h('button', { class: 'btn sm dng', type: 'button', onclick: async () => {
                if (!(await confirmBox('Discard draft?', 'Delete the unpublished draft from the on-page editor?', 'Discard'))) return;
                try {
                  await api('/api/admin/layout/draft', { method: 'DELETE' });
                  state.hasDraft = false;
                  toast('Draft discarded');
                  draw();
                } catch (e) { toast(e.message, true); }
              } }, 'Discard')))
        : null;

      // Revision history card (one-click rollback)
      const histBox = h('div', { class: 'ly-list' });
      if (state.history.length) {
        state.history.forEach((rev) => {
          const when = new Date(rev.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
          histBox.append(h('div', { class: 'ly-item' },
            h('div', { class: 'ly-meta' },
              h('div', { class: 'ly-title' }, h('b', {}, rev.label), ' ', h('span', { class: 'pill off', style: 'font-size:.58rem' }, when)),
              h('small', { class: 'muted' }, rev.summary || '')),
            h('div', { class: 'ly-ctrls' },
              h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                if (!(await confirmBox('Rollback layout?', `Restore "${rev.label}" (${when}) to the live home page? The current live version will be saved in history.`, 'Rollback'))) return;
                try {
                  const res = await api('/api/admin/layout/rollback', { method: 'POST', body: { id: rev.id } });
                  state.layout = res.layout;
                  state.dirty = false;
                  toast('Rolled back & live');
                  await reloadMeta();
                  draw();
                } catch (e) { toast(e.message, true); }
              } }, 'Rollback'))));
        });
      } else {
        histBox.append(h('div', { class: 'card empty' }, 'No previous published versions yet. Snapshots appear automatically whenever you save or publish.'));
      }

      root.replaceChildren(
        topBar,
        draftBanner,
        h('p', { class: 'muted', style: 'margin:0 0 1rem' }, 'Drag sections to reshuffle the home page, toggle visibility or theme, edit copy, or add new template blocks. Click Save layout to publish live.'),
        heroCard,
        copyCard,
        h('div', { class: 'head', style: 'margin:.4rem 0 .6rem' },
          h('span', { style: 'font:800 .78rem var(--d);letter-spacing:.1em;text-transform:uppercase' }, `Page Sections (${L.sections.length})`)),
        secList,
        h('div', { class: 'head', style: 'margin:2rem 0 .6rem' },
          h('span', { style: 'font:800 .78rem var(--d);letter-spacing:.1em;text-transform:uppercase' }, `Home Screen Projects (${featuredCount} shown)`),
          h('small', { class: 'muted' }, 'Changes save instantly')),
        projList,
        h('div', { class: 'head', style: 'margin:2rem 0 .6rem' },
          h('span', { style: 'font:800 .78rem var(--d);letter-spacing:.1em;text-transform:uppercase' }, `Revision History (${state.history.length})`),
          h('small', { class: 'muted' }, 'Last 8 published versions')),
        histBox);
    };

    const reloadMeta = async () => {
      try {
        const [dr, hr] = await Promise.all([api('/api/admin/layout/draft'), api('/api/admin/layout/history')]);
        state.hasDraft = !!dr.hasDraft;
        state.history = hr.history || [];
      } catch {}
    };

    Promise.all([api('/api/admin/layout'), api('/api/admin/layout/draft'), api('/api/admin/layout/history')]).then(([res, dr, hr]) => {
      state.layout = res.layout;
      state.templates = res.templates || [];
      state.projects = res.projects || [];
      state.hasDraft = !!dr.hasDraft;
      state.history = hr.history || [];
      draw();
    }).catch((e) => {
      root.replaceChildren(h('div', { class: 'card empty' }, e.message));
    });

    return root;
  }

  window.GRLAYOUT = { view };
})();
