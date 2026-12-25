const app = getApp();
const { applyTheme } = require('../../../utils/theme');

Page({
  data: {
    examId: '',
    examName: '',
    fullScore: 100,
    subjects: [],
    subjectIndex: 0,
    subject: '',
    rows: [], // 当前科目：{ openid, name, no, val }
    loading: true,
    saving: false,
    batchOpen: false,
    batchText: '',
    posterH: 0
  },

  onLoad(options) {
    applyTheme(this);
    const examId = (options && options.examId) || '';
    if (!examId) {
      wx.showToast({ title: '缺少考试参数', icon: 'none' });
      return;
    }
    this.setData({ examId });
    this.load();
  },

  load() {
    this.setData({ loading: true });
    app
      .cloudGetExamScores(this.data.examId)
      .then((r) => {
        if (!r.ok) {
          this.setData({ loading: false });
          wx.showToast({ title: r.msg || '加载失败', icon: 'none' });
          return;
        }
        this._scores = r.scores || {}; // { openid: { 科目: 分数 } }
        this._students = r.students || [];
        const subjects = (r.exam && r.exam.subjects) || [];
        this.setData({
          loading: false,
          examName: (r.exam && r.exam.name) || '',
          fullScore: (r.exam && r.exam.fullScore) || 100,
          subjects,
          subjectIndex: 0,
          subject: subjects[0] || ''
        });
        this.buildRows();
      })
      .catch(() => {
        this.setData({ loading: false });
        wx.showToast({ title: '网络/云函数错误', icon: 'none' });
      });
  },

  // 按当前科目，拼出「学生 + 已录分数」列表
  buildRows() {
    const sub = this.data.subject;
    const rows = this._students.map((s) => {
      const map = this._scores[s.openid] || {};
      const v = map[sub];
      return {
        openid: s.openid,
        name: s.name,
        no: s.no,
        val: typeof v === 'number' ? String(v) : ''
      };
    });
    this.setData({ rows });
  },

  pickSubject(e) {
    const i = Number(e.currentTarget.dataset.index);
    if (i === this.data.subjectIndex) return;
    this.setData({ subjectIndex: i, subject: this.data.subjects[i] });
    this.buildRows();
  },

  onInput(e) {
    const i = Number(e.currentTarget.dataset.index);
    const rows = this.data.rows.slice();
    rows[i] = { ...rows[i], val: e.detail.value };
    this.setData({ rows });
  },

  // ---------- 批量粘贴 ----------
  openBatch() {
    this.setData({ batchOpen: true, batchText: '' });
  },

  closeBatch() {
    this.setData({ batchOpen: false, batchText: '' });
  },

  onBatchInput(e) {
    this.setData({ batchText: e.detail.value });
  },

  // 支持三种写法，一行一条：
  //   学号 分数  /  学号,分数  /  只写分数（按名单顺序从上往下填）
  // 解析完只改表格里的输入框，不自动保存——老师还能先核对再点保存
  applyBatch() {
    const text = String(this.data.batchText || '');
    const lines = text
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!lines.length) {
      wx.showToast({ title: '粘贴内容为空', icon: 'none' });
      return;
    }

    const fullScore = this.data.fullScore || 100;
    const rows = this.data.rows.slice();
    const byNo = {};
    rows.forEach((r, i) => {
      if (r.no) byNo[String(r.no).trim()] = i;
    });

    let matched = 0;
    let skipped = 0;
    let cursor = 0;

    lines.forEach((line) => {
      const parts = line.split(/[\s,，\t]+/).filter(Boolean);
      let key = '';
      let scoreText = '';
      if (parts.length >= 2) {
        key = parts[0];
        scoreText = parts[parts.length - 1];
      } else {
        scoreText = parts[0];
      }

      const n = Number(scoreText);
      if (scoreText === '' || isNaN(n) || n < 0 || n > fullScore) {
        skipped++;
        return;
      }

      if (key) {
        const idx = byNo[key];
        if (idx === undefined) {
          skipped++;
          return;
        }
        rows[idx] = { ...rows[idx], val: String(n) };
        matched++;
        return;
      }

      // 只有分数：按名单顺序填到下一个还空着的学生
      while (cursor < rows.length && rows[cursor].val !== '') cursor++;
      if (cursor >= rows.length) {
        skipped++;
        return;
      }
      rows[cursor] = { ...rows[cursor], val: String(n) };
      cursor++;
      matched++;
    });

    this.setData({ rows, batchOpen: false, batchText: '' });
    wx.showToast({
      title: '填了 ' + matched + ' 条' + (skipped ? '，跳过 ' + skipped + ' 行' : ''),
      icon: 'none'
    });
  },

  // ---------- 导出：整张成绩表复制成制表符分隔文本，粘进 Excel 自动分列 ----------
  copyScores() {
    const subjects = this.data.subjects || [];
    const students = this._students || [];
    if (!students.length) {
      wx.showToast({ title: '还没有学生', icon: 'none' });
      return;
    }
    const lines = [['学号', '姓名'].concat(subjects).join('\t')];
    students.forEach((s) => {
      const map = (this._scores && this._scores[s.openid]) || {};
      const cells = subjects.map((sub) => (typeof map[sub] === 'number' ? String(map[sub]) : ''));
      lines.push([s.no || '', s.name || ''].concat(cells).join('\t'));
    });
    wx.setClipboardData({ data: lines.join('\n') });
  },

  // ---------- 成绩单图片：画一张能直接发家长群的图 ----------
  // 每页最多 60 人；人数更多时生成多页图片，避免漏掉后面的学生。
  generatePoster() {
    const students = this._students || [];
    if (!students.length) {
      wx.showToast({ title: '还没有学生', icon: 'none' });
      return;
    }
    const PAGE_SIZE = 60;
    const pages = [];
    for (let i = 0; i < students.length; i += PAGE_SIZE) {
      pages.push(students.slice(i, i + PAGE_SIZE));
    }
    const W = 750;
    const PAD = 36;
    const HEAD = 180;
    const THEAD = 56;
    const ROW = 52;
    const FOOT = 56;
    const files = [];

    wx.showLoading({ title: '生成成绩单', mask: true });
    const renderPage = (pageIndex) => {
      if (pageIndex >= pages.length) {
        wx.hideLoading();
        wx.previewImage({ urls: files, current: files[0] });
        return;
      }
      const rows = pages[pageIndex];
      const H = HEAD + THEAD + rows.length * ROW + FOOT;
      // 画布随页数高度变化，等布局完成后再画。
      this.setData({ posterH: H }, () => {
        setTimeout(() => {
          this.drawPoster(
            W,
            H,
            PAD,
            HEAD,
            THEAD,
            ROW,
            rows,
            pageIndex + 1,
            pages.length,
            (tempFilePath) => {
              if (!tempFilePath) return;
              files.push(tempFilePath);
              renderPage(pageIndex + 1);
            }
          );
        }, 60);
      });
    };
    renderPage(0);
  },

  drawPoster(W, H, PAD, HEAD, THEAD, ROW, rows, pageNo, pageCount, done) {
    const subjects = this.data.subjects || [];
    const finish = (filePath) => {
      if (typeof done === 'function') done(filePath || '');
    };
    wx.createSelectorQuery()
      .in(this)
      .select('#poster')
      .fields({ node: true, size: true })
      .exec((res) => {
        const canvas = res && res[0] && res[0].node;
        if (!canvas) {
          wx.hideLoading();
          wx.showToast({ title: '画布初始化失败', icon: 'none' });
          finish();
          return;
        }
        const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, W, H);

        // 顶部渐变条
        const g = ctx.createLinearGradient(0, 0, W, HEAD);
        g.addColorStop(0, '#5B7CFF');
        g.addColorStop(1, '#7E5BFF');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, HEAD);

        const app = getApp();
        const cls = (app.getProfile('teacher') || {}).className || '';

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 40px sans-serif';
        ctx.fillText(this.data.examName || '成绩单', PAD, 74);
        ctx.font = '24px sans-serif';
        ctx.fillText(
          (cls ? cls + ' · ' : '') +
            '满分 ' +
            (this.data.fullScore || 100) +
            ' 分 · 共 ' +
            this._students.length +
            ' 人' +
            (pageCount > 1 ? ' · 第 ' + pageNo + '/' + pageCount + ' 页' : ''),
          PAD,
          118
        );

        // 列位置：学号 / 姓名 / 各科 / 总分
        const colNo = PAD;
        const colName = PAD + 82;
        const colSubj = PAD + 230;
        const colTotal = W - PAD - 80;
        const subjGap = subjects.length ? (colTotal - colSubj - 40) / subjects.length : 0;

        ctx.fillStyle = '#8A90A2';
        ctx.font = '22px sans-serif';
        const headY = HEAD + 34;
        ctx.fillText('学号', colNo, headY);
        ctx.fillText('姓名', colName, headY);
        subjects.forEach((s, i) => ctx.fillText(s, colSubj + i * subjGap, headY));
        ctx.fillText('总分', colTotal, headY);

        ctx.strokeStyle = '#F2F3F7';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(PAD, HEAD + THEAD - 12);
        ctx.lineTo(W - PAD, HEAD + THEAD - 12);
        ctx.stroke();

        rows.forEach((stu, r) => {
          const baseY = HEAD + THEAD + r * ROW + 34;
          if (r % 2 === 1) {
            ctx.fillStyle = '#FAFBFE';
            ctx.fillRect(PAD - 8, baseY - 30, W - (PAD - 8) * 2, ROW - 4);
          }
          const map = (this._scores && this._scores[stu.openid]) || {};
          let total = 0;

          ctx.fillStyle = '#1F2430';
          ctx.font = '24px sans-serif';
          ctx.fillText(stu.no || '', colNo, baseY);
          ctx.font = 'bold 24px sans-serif';
          ctx.fillText(stu.name || '', colName, baseY);

          ctx.font = '24px sans-serif';
          subjects.forEach((s, i) => {
            const v = map[s];
            ctx.fillText(typeof v === 'number' ? String(v) : '—', colSubj + i * subjGap, baseY);
            if (typeof v === 'number') total += v;
          });

          ctx.font = 'bold 26px sans-serif';
          ctx.fillStyle = '#3D5AFE';
          ctx.fillText(String(total), colTotal, baseY);
        });

        ctx.fillStyle = '#A6ABC0';
        ctx.font = '20px sans-serif';
        const d = new Date();
        const stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        ctx.fillText(
          '班管管 · ' + stamp + (pageCount > 1 ? ' · 第 ' + pageNo + '/' + pageCount + ' 页' : ''),
          PAD,
          H - 24
        );

        wx.canvasToTempFilePath({
          canvas,
          x: 0,
          y: 0,
          width: W,
          height: H,
          destWidth: W * 2,
          destHeight: H * 2,
          success: (out) => {
            finish(out.tempFilePath);
          },
          fail: () => {
            wx.hideLoading();
            wx.showToast({ title: '导出失败，请重试', icon: 'none' });
            finish();
          }
        });
      });
  },

  save() {
    if (this.data.saving) return;
    const { examId, subject, rows } = this.data;
    const fullScore = this.data.fullScore || 100;

    // 先在前端拦一道，把「哪个学生超了多少分」说清楚；云函数里还会再校验一次
    // 空值不是"跳过"，而是"清空该科目分数"——录错了要能删掉
    const items = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const raw = String(row.val).trim();
      const prev = this._scores[row.openid] || {};
      const had = typeof prev[subject] === 'number';

      if (raw === '') {
        if (had) items.push({ openid: row.openid, name: row.name, score: null });
        continue;
      }

      const n = Number(raw);
      if (isNaN(n) || n < 0 || n > fullScore) {
        wx.showToast({
          title: (row.name || '某位同学') + ' 的分数需在 0–' + fullScore + ' 之间',
          icon: 'none'
        });
        return;
      }
      items.push({ openid: row.openid, name: row.name, score: n });
    }

    if (!items.length) {
      wx.showToast({ title: '没有需要保存的改动', icon: 'none' });
      return;
    }

    this.setData({ saving: true });
    wx.showLoading({ title: '保存中' });
    app
      .cloudInputScores({ examId, subject, items })
      .then((r) => {
        wx.hideLoading();
        this.setData({ saving: false });
        if (!r.ok) {
          wx.showToast({ title: r.msg || '保存失败', icon: 'none' });
          return;
        }
        // 同步到本地缓存，切科目再回来不丢；被清空的科目要从缓存里删掉
        items.forEach((it) => {
          this._scores[it.openid] = this._scores[it.openid] || {};
          if (it.score === null) {
            delete this._scores[it.openid][subject];
          } else {
            this._scores[it.openid][subject] = it.score;
          }
        });
        const saved = r.saved || 0;
        const cleared = r.cleared || 0;
        let msg = '已保存 ' + saved + ' 条';
        if (cleared) msg += '，清除 ' + cleared + ' 条';
        wx.showToast({ title: msg, icon: 'success' });
        this.buildRows();
      })
      .catch(() => {
        wx.hideLoading();
        this.setData({ saving: false });
        wx.showToast({ title: '网络/云函数错误', icon: 'none' });
      });
  }
});
