const app = getApp();
const { applyTheme } = require('../../../utils/theme');

Page({
  data: {
    homeworkId: '',
    title: '作业',
    loading: true,
    done: [],
    missing: [],
    total: 0,
    doneCount: 0,
    lateCount: 0
  },

  onLoad(options) {
    applyTheme(this);
    const homeworkId = (options && options.homeworkId) || '';
    if (!homeworkId) {
      wx.showToast({ title: '缺少作业参数', icon: 'none' });
      return;
    }
    this.setData({
      homeworkId,
      title: decodeURIComponent((options && options.title) || '作业')
    });
    this.load();
  },

  load() {
    this.setData({ loading: true });
    app
      .cloudHomeworkDetail(this.data.homeworkId)
      .then((r) => {
        this.setData({ loading: false });
        if (!r || !r.ok) {
          wx.showToast({ title: (r && r.msg) || '加载失败', icon: 'none' });
          return;
        }
        const done = (r.done || []).map((x) => ({
          ...x,
          images: Array.isArray(x.images) ? x.images : [],
          // 批改面板：默认收起，展开时用输入值回填，取消不会污染已保存的分数
          editing: false,
          scoreInput: typeof x.score === 'number' ? String(x.score) : '',
          commentInput: x.comment || ''
        }));
        this.setData({
          done,
          missing: r.missing || [],
          total: r.total || 0,
          doneCount: r.doneCount || 0,
          lateCount: r.lateCount || 0
        });
      })
      .catch(() => {
        this.setData({ loading: false });
        app.showError('提交详情加载失败');
      });
  },

  previewImage(e) {
    const { urls, current } = e.currentTarget.dataset;
    if (urls && urls.length) wx.previewImage({ urls, current });
  },

  // ---------- 批改 ----------
  toggleGrade(e) {
    const i = Number(e.currentTarget.dataset.index);
    const item = this.data.done[i];
    if (!item) return;
    // 展开时用服务端的值回填，避免上次取消留下的脏输入
    this.setData({
      ['done[' + i + '].editing']: !item.editing,
      ['done[' + i + '].scoreInput']: typeof item.score === 'number' ? String(item.score) : '',
      ['done[' + i + '].commentInput']: item.comment || ''
    });
  },

  onGradeInput(e) {
    const i = Number(e.currentTarget.dataset.index);
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ ['done[' + i + '].' + field]: e.detail.value });
  },

  saveGrade(e) {
    const i = Number(e.currentTarget.dataset.index);
    const item = this.data.done[i];
    if (!item || this._saving) return;

    const raw = String(item.scoreInput == null ? '' : item.scoreInput).trim();
    let score = null;
    if (raw !== '') {
      const n = Number(raw);
      if (isNaN(n) || n < 0 || n > 100) {
        wx.showToast({ title: '分数需在 0–100 之间', icon: 'none' });
        return;
      }
      score = Math.round(n);
    }

    this._saving = true;
    wx.showLoading({ title: '保存中' });
    app
      .cloudGradeHomework(this.data.homeworkId, item.openid, score, item.commentInput || '')
      .then((r) => {
        wx.hideLoading();
        this._saving = false;
        if (!r || !r.ok) {
          wx.showToast({ title: (r && r.msg) || '保存失败', icon: 'none' });
          return;
        }
        this.setData({
          ['done[' + i + '].score']: r.score,
          ['done[' + i + '].comment']: r.comment,
          ['done[' + i + '].graded']: r.score !== null || !!r.comment,
          ['done[' + i + '].editing']: false
        });
        wx.showToast({ title: '已保存', icon: 'success' });
      })
      .catch(() => {
        wx.hideLoading();
        this._saving = false;
        app.showError('保存失败，请检查网络');
      });
  },

  copyMissing() {
    const missing = this.data.missing || [];
    if (!missing.length) {
      wx.showToast({ title: '全班都交了', icon: 'none' });
      return;
    }
    const text = missing.map((x) => (x.no ? x.no + ' ' : '') + x.name).join('、');
    wx.setClipboardData({ data: text });
  }
});
