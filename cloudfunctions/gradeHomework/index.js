// 云函数：gradeHomework —— 老师给某位学生的作业提交打分、写评语
// 只动 submissions 里的 score / comment / gradedAt 三个字段，不新建集合。
// 学生端通过 listHomework 读回自己那条的分数和评语。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const MAX_COMMENT = 200;
const MAX_SCORE = 100;

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, msg: '未登录' };

  const homeworkId = String(event.homeworkId || '');
  const studentOpenid = String(event.studentOpenid || '');
  if (!homeworkId || !studentOpenid) return { ok: false, msg: '参数错误' };

  const u = await db.collection('users').where({ openid: OPENID }).limit(1).get();
  if (!u.data.length) return { ok: false, msg: '未注册' };
  const user = u.data[0];
  if (user.role !== 'teacher') return { ok: false, msg: '仅老师可批改作业' };
  if (!user.classId) return { ok: false, msg: '请先选择班级' };

  // 作业必须属于自己当前班级，否则手工构造 homeworkId 就能批改别班作业
  const hw = await db.collection('homeworks').doc(homeworkId).get().catch(() => null);
  if (!hw || !hw.data) return { ok: false, msg: '作业不存在' };
  if ((hw.data.classId || '') !== user.classId) return { ok: false, msg: '无权批改该作业' };

  const sub = await db
    .collection('submissions')
    .where({ homeworkId, studentOpenid })
    .limit(1)
    .get();
  if (!sub.data.length) return { ok: false, msg: '该学生还没有提交' };
  const doc = sub.data[0];

  // 评语统一按字符串处理：传对象时 trim 会抛异常，超长直接截断
  const comment = String(event.comment == null ? '' : event.comment)
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, MAX_COMMENT);

  // 分数允许为空（撤销批改）；给了就必须是 0~100 的整数
  let score = event.score;
  const empty = score === null || score === undefined || score === '';
  if (empty) {
    score = null;
  } else {
    const n = Number(score);
    if (isNaN(n) || n < 0 || n > MAX_SCORE) {
      return { ok: false, msg: '分数需在 0–' + MAX_SCORE + ' 之间' };
    }
    score = Math.round(n);
  }

  await db.collection('submissions').doc(doc._id).update({
    data: {
      score,
      comment,
      gradedAt: score === null && !comment ? 0 : Date.now(),
      gradedBy: OPENID,
      ts: Date.now()
    }
  });

  return {
    ok: true,
    score,
    comment,
    studentName: doc.studentName || ''
  };
};
