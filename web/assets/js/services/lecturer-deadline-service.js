(() => {
  const app = globalThis.IE104 = globalThis.IE104 || {};
  app.services ||= {};
  const time = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const dateTime = value => Number.isFinite(Date.parse(value))
    ? time.format(new Date(value)).replace(' ', 'T') + '+07:00' : '';
  const today = (now = new Date()) => dateTime(now).slice(0, 10);

  function listLinkedProjects() {
    const topics = app.services.lecturerTopics;
    const catalogue = topics.list('supervised');
    const projects = app.services.teaching.listSupervisedProjects().map(({ project }) => project)
      .filter(project => topics.isListedInSupervisedTab(project));
    const entries = [
      ...catalogue.map(project => ({ ...project, id: project.workspaceId || project.id,
        detailUrl: topics.detailUrl(project) })),
      ...projects.map(project => ({ ...project,
        detailUrl: `chi-tiet-de-tai-dang-huong-dan-giang-vien.html?project=${encodeURIComponent(project.id)}` })),
    ];
    // A workspace can appear in both sources; keep only one calendar for it.
    return [...new Map(entries.filter(project => project.status === 'dang-thuc-hien')
      .map(project => [project.id, project])).values()];
  }

  async function getCalendarState() {
    const warnings = [];
    const sourceError = app.proposalDatabase?.error?.();
    const projects = listLinkedProjects();
    const calendars = await Promise.all(projects.map(async project => {
      try {
        const state = app.services.lecturerTopics.workspaceState(project.id);
        if (state.project.status !== 'dang-thuc-hien') return null;
        const uploadsService = app.services.studentSubmissions;
        let uploads = [];
        let uploadsUnavailable = false;
        if (!state.readOnly && state.requirements.length) {
          try { uploads = await uploadsService.readUploads(project.id, 'lecturer'); }
          catch { uploadsUnavailable = true; warnings.push(project.title); }
        }
        const submissions = uploadsService.visibleSubmissions(project.id, state.submissions, uploads);
        const events = [];
        const base = project.detailUrl.split('#')[0];
        const milestones = app.data.projectMilestones?.find(item => item.projectId === project.id)?.dates || [];
        const reports = [
          ['progress-report', 'Hạn nộp báo cáo tiến độ', 'Báo cáo tiến độ',
            project.outline?.progressReportDate || project.progressReportDate || milestones.find(item => item.id === 'progress-report')?.date],
          ['deadline', 'Hạn nộp báo cáo cuối cùng', 'Báo cáo cuối cùng',
            project.outline?.finalReportDate || project.outline?.endDate || project.finalReportDate || project.completesAt ||
              milestones.find(item => item.id === 'final-report')?.date],
        ];
        for (const [id, name, label, value] of reports) {
          const due = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : dateTime(value);
          if (due) events.push({ id: `${project.id}--${id}`, topicId: project.id, kind: 'topic',
            due, date: due.slice(0, 10), name, label, detailUrl: `${base}#tong-quan` });
        }
        for (const requirement of state.requirements.filter(item => !item.deletedAt)) {
          const due = dateTime(requirement.deadline);
          if (!due) continue;
          const latest = submissions.filter(item => item.requirementId === requirement.id)
            .sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))[0];
          const locked = state.submissionsLocked || requirement.locked;
          const status = latest?.feedback ? 'responded' : latest ? 'awaiting' : uploadsUnavailable ? 'unknown' : locked ? 'locked'
            : Date.parse(due) < Date.now() ? 'overdue' : 'pending';
          events.push({ id: `${project.id}--${requirement.id}`, topicId: project.id, kind: 'submission',
            due, date: due.slice(0, 10), name: requirement.title, status,
            calendarId: `requirement:${requirement.id}`,
            submitted: dateTime(latest?.submittedAt), detailUrl: `${base}#bai-nop` });
        }
        const group = app.services.lecturerTopics.supervisedParticipants(state.project, state.team.members).label;
        return { id: project.id, title: project.title, group, detailUrl: project.detailUrl, events };
      } catch {
        warnings.push(project.title);
        return null;
      }
    }));
    return { projects: calendars.filter(Boolean), warning: sourceError
      ? 'Không tải được lịch hạn nộp. Tải lại trang để thử lại.'
      : warnings.length ? `Không tải được hạn của ${warnings.length} đề tài. Tải lại trang để thử lại.` : '' };
  }

  app.services.lecturerDeadlines = { today, listLinkedProjects, getCalendarState };
})();
