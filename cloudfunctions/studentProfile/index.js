// 云函数：studentProfile —— 老师查看本班某个学生的完整档案
// 入参：openid（学生）
// 返回：基本信息 + 最近考试成绩 + 作业提交统计 + 最近的点评
// 只读，不改任何数据；数据全部来自已有的 users / exams / scores / homeworks / submissions / reviews
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const MAX_EXAMS = 10;
const MAX_REVIEWS = 10;

function mean(arr) {
  if (!arr.length) return 0;
  return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1));
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, msg: '未登录' };

  const target = String(event.openid || '');
  if (!target) return { ok: false, msg: '参数错误' };

  const u = await db.collection('users').where({ openid: OPENID }).limit(1).get();
  if (!u.data.length) return { ok: false, msg: '未注册' };
  const user = u.data[0];
  if (user.role !== 'teacher') return { ok: false, msg: '仅老师可查看学生档案' };
  if (!user.classId) return { ok: false, msg: '请先选择班级' };

  const s = await db.collection('users').where({ openid: target }).limit(1).get();
  if (!s.data.length) return { ok: false, msg: '该学生不存在' };
  const stu = s.data[0];
  // 只能看本班学生：否则手工构造 openid 就能翻别班的成绩和点评
  if (stu.role !== 'student' || stu.classId !== user.classId) {
    return { ok: false, msg: '该学生不在本班' };
  }

  const student = {
    openid: stu.openid,
    name: stu.name || '未注册姓名',
    no: stu.studentNo || '',
    gender: stu.gender || '',
    signature: stu.signature || ''
  };

  // ---- 成绩：最近 10 场已发布考试里该生的总分 ----
  const ex = await db
    .collection('exams')
    .where({ classId: user.classId, published: true })
    .orderBy('ts', 'desc')
    .limit(MAX_EXAMS)
    .get();
  const examsRaw = (ex.data || []).slice().reverse(); // 翻回时间正序，页面按从旧到新展示

  const exams = [];
  if (examsRaw.length) {
    const sc = await db
      .collection('scores')
      .where({ studentOpenid: target })
      .limit(200)
      .get();
    const byExam = {};
    (sc.data || []).forEach((d) => {
      byExam[d.examId] = d;
    });

    examsRaw.forEach((e) => {
      const doc = byExam[e._id];
      if (!doc || !doc.scores) return;
      const vals = Object.values(doc.scores).filter((v) => typeof v === 'number');
      if (!vals.length) return;
      const fullScore = Number(e.fullScore) > 0 ? Number(e.fullScore) : 100;
      exams.push({
        examId: e._id,
        name: e.name || '考试',
        date: e.date || '',
        total: vals.reduce((a, b) => a + b, 0),
        avg: mean(vals),
        fullScore
      });
    });
  }

  // ---- 作业：本班作业总数 vs 这个学生的提交情况 ----
  const hwCnt = await db.collection('homeworks').where({ classId: user.classId }).count();
  const hwIds = new Set();
  const PAGE = 1000;
  const hws = [];
  for (let skip = 0; skip < 5000; skip += PAGE) {
    const part = await db
      .collection('homeworks')
      .where({ classId: user.classId })
      .field({ _id: true })
      .skip(skip)
      .limit(PAGE)
      .get();
    (part.data || []).forEach((h) => hws.push(h));
    if (!part.data || part.data.length < PAGE) break;
  }
  hws.forEach((h) => hwIds.add(h._id));

  const subs = [];
  for (let skip = 0; skip < 5000; skip += PAGE) {
    const part = await db
      .collection('submissions')
      .where({ studentOpenid: target })
      .field({ homeworkId: true, late: true, score: true, status: true })
      .skip(skip)
      .limit(PAGE)
      .get();
    (part.data || []).forEach((x) => subs.push(x));
    if (!part.data || part.data.length < PAGE) break;
  }
  // 只认本班作业的提交：学生换过班时，旧班的提交不该算进当前班的完成率
  const mine = subs.filter((x) => x.status === '已提交' && hwIds.has(x.homeworkId));
  const gradedScores = mine.map((x) => x.score).filter((v) => typeof v === 'number');

  const homework = {
    total: hwCnt.total || 0,
    done: mine.length,
    late: mine.filter((x) => x.late).length,
    graded: gradedScores.length,
    avgScore: gradedScores.length ? mean(gradedScores) : null
  };

  // ---- 点评：最近 10 条 ----
  const rv = await db
    .collection('reviews')
    .where({ studentOpenid: target, classId: user.classId })
    .orderBy('ts', 'desc')
    .limit(MAX_REVIEWS)
    .get();
  const reviews = (rv.data || []).map((r) => ({
    type: r.type || '点评',
    content: r.content || '',
    ts: r.ts || 0,
    reply: r.reply || ''
  }));

  return { ok: true, student, exams, homework, reviews };
};
