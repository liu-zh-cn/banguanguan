// 云函数：deleteExam —— 删除一场还没有成绩的考试
// 有成绩或已发布的考试不允许删：学生端可能已经看到分数，静默删除会让成绩凭空消失
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, msg: '未登录' };

  const examId = String(event.examId || '');
  if (!examId) return { ok: false, msg: '参数错误' };

  const u = await db.collection('users').where({ openid: OPENID }).limit(1).get();
  if (!u.data.length) return { ok: false, msg: '未注册' };
  const user = u.data[0];
  if (user.role !== 'teacher') return { ok: false, msg: '仅老师可删除考试' };
  if (!user.classId) return { ok: false, msg: '请先选择班级' };

  // 删考试属于班主任专属操作：普通老师可以录成绩，但不能让一场考试连带成绩消失
  const c = await db.collection('classes').doc(user.classId).get().catch(() => null);
  if (!c || !c.data) return { ok: false, msg: '班级不存在' };
  if (c.data.ownerOpenid !== OPENID) return { ok: false, msg: '仅班主任可删除考试' };

  const e = await db.collection('exams').doc(examId).get().catch(() => null);
  if (!e || !e.data) return { ok: false, msg: '考试不存在' };
  if (e.data.classId !== user.classId) return { ok: false, msg: '无权操作' };
  if (e.data.published) return { ok: false, msg: '已发布的考试不能删除，请先撤回发布' };

  // 清空某一科后可能留下 scores: {} 的空文档，不能按文档数量判断是否还有成绩。
  const scoreDocs = [];
  const PAGE = 1000;
  for (let skip = 0; skip < 5000; skip += PAGE) {
    const res = await db
      .collection('scores')
      .where({ examId })
      .field({ scores: true })
      .skip(skip)
      .limit(PAGE)
      .get();
    (res.data || []).forEach((d) => scoreDocs.push(d));
    if (!res.data || res.data.length < PAGE) break;
  }
  const hasScores = scoreDocs.some((d) =>
    Object.values(d.scores || {}).some((v) => typeof v === 'number')
  );
  if (hasScores) return { ok: false, msg: '已有成绩，不能删除' };

  for (let i = 0; i < scoreDocs.length; i += 50) {
    await Promise.all(
      scoreDocs.slice(i, i + 50).map((d) =>
        db.collection('scores').doc(d._id).remove().catch(() => null)
      )
    );
  }

  const del = await db.collection('exams').doc(examId).remove();
  if (!del || !del.stats || !del.stats.removed) return { ok: false, msg: '删除失败，请重试' };
  // 看板缓存里可能还留着这场考试，删掉让下次重新计算
  await db.collection('class_stats').doc(user.classId).remove().catch(() => null);

  return { ok: true };
};
