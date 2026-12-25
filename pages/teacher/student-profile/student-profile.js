const app = getApp();
const { applyTheme } = require('../../../utils/theme');
const { fmtTime } = require('../../../utils/format');

const REVIEW_TYPES = ['表扬', '进步', '建议'];

Page({
  data: {
    openid: '',
    loading: true,
    student: {},
    exams: [],
    homework: {},
    reviews: [],
    // 成绩折线用的数据：只有两次以上才画得出来
    trendReady: false,
    trendData: {}
  },

  onLoad(options) {
    const openid = (options && options.openid) || '';
    if (!openid) {
      wx.showToast({ title: '缺少学生参数', icon: 'none' });
      return;
    }
    this.setData({ openid });
    this.load();
  },

  onShow() {
    applyTheme(this);
  },

  load() {
    this.setData({ loading: true });
    app
      .cloudStudentProfile(this.data.openid)
      .then((r) => {
        this.setData({ loading: false });
        if (!r || !r.ok) {
          wx.showToast({ title: (r && r.msg) || '加载失败', icon: 'none' });
          return;
        }
        const exams = (r.exams || []).map((e) => ({
          ...e,
          dateText: e.date || ''
        }));
        const reviews = (r.reviews || []).map((v) => ({
          ...v,
          timeText: fmtTime(v.ts)
        }));
        const trendReady = exams.length >= 2;
        this.setData({
          student: r.student || {},
          exams,
          homework: r.homework || {},
          reviews,
          trendReady,
          trendData: trendReady
            ? {
                labels: exams.map((e) => e.name),
                values: exams.map((e) => e.avg),
                max: 100
              }
            : {}
        });
        wx.setNavigationBarTitle({ title: (r.student && r.student.name) || '学生档案' });
      })
      .catch(() => {
        this.setData({ loading: false });
        app.showError('档案加载失败');
      });
  },

  // 写点评：和班级页同一个入口，只是这里点完不离开
  writeReview() {
    const name = this.data.student.name || '该学生';
    wx.showActionSheet({
      itemList: REVIEW_TYPES,
      success: (res) => {
        const type = REVIEW_TYPES[res.tapIndex];
        wx.showModal({
          title: '给 ' + name + ' 写点评（' + type + '）',
          editable: true,
          placeholderText: '写点鼓励或建议…',
          success: (r2) => {
            if (!r2.confirm) return;
            const content = (r2.content || '').trim();
            if (!content) {
              wx.showToast({ title: '点评内容不能为空', icon: 'none' });
              return;
            }
            wx.showLoading({ title: '发送中' });
            app
              .cloudAddReview({
                studentOpenid: this.data.openid,
                studentName: this.data.student.name || '',
                type,
                content
              })
              .then((r3) => {
                wx.hideLoading();
                if (!r3 || !r3.ok) {
                  wx.showToast({ title: (r3 && r3.msg) || '发送失败', icon: 'none' });
                  return;
                }
                wx.showToast({ title: '已发送', icon: 'success' });
                this.load();
              })
              .catch(() => {
                wx.hideLoading();
                app.showError('发送失败，请检查网络');
              });
          }
        });
      }
    });
  },

  // 点考试名跳到成绩录入页，省得回班级页再点一次
  goExam(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/teacher/score-input/score-input?examId=' + id });
  }
});
