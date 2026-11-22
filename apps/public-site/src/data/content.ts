import tracks from "./videos-2026.json";
import archiveVideos from "./videos-archive.json";
import type { Track } from "./video";
import { z } from "astro/zod";
export const site = {
  name: "中山大学合唱团（东校园）",
  short: "中大东团",
  introduction:
    "东团成立于2004年10月17日。每年12月的新年音乐会、6月的毕业音乐会，是我们与校园相约的两个时刻；平日里，也参与校内外演出。从省级大学生艺术展演到全国大学生艺术展演，团员们在排练中学习聆听，把各自的声音唱成合声。",
  motto: "有爱 · 专业 · 传承",
  bili: "https://space.bilibili.com/3546566482725565",
  workspace: import.meta.env.PUBLIC_WORKSPACE_URL || (import.meta.env.PROD ? "https://workspace.ghowlchoir.top" : "http://127.0.0.1:4174"),
};
export const recruitment = {
  status: "ended",
  year: 2026,
  label: "本轮招新已结束",
} as const;
export type Performance = {
  slug: string;
  title: string;
  date: string;
  kind: string;
  image?: string;
  caption?: string;
  summary: string;
  tracks?: Track[];
  relatedTracks?: Track[];
  mediaNote?: string;
  programme?: {section: string; songs: string[]}[];
  textCover?: boolean;
};
export const performances: Performance[] = [
  {
    slug: "meet-you-2026",
    title: "想要遇见你",
    date: "2026-06-14",
    kind: "毕业音乐会",
    image: "concert-group.jpg",
    caption: "2026年毕业音乐会「想要遇见你」演出合影",
    summary:
      "把共鸣、远行和道别都唱进这个夏天。2026年毕业音乐会的23段影像，留下我们相遇的声音。",
    tracks,
  },
  {
    slug: "star-journey-2026",
    title: "星河行旅",
    date: "2025-12-21",
    kind: "新年音乐会",
    summary: "在岁末相聚，让歌声与星光同行。2026新年音乐会于2025年12月21日举行，为新一年的旅程送上祝愿。",
    tracks: archiveVideos["star-journey-2026"],
    mediaNote: "已收录19段影像。原投稿注明《仙才叹》《西风》未收录。",
  },
  {
    slug: "world-echo-2025",
    title: "世界回声",
    date: "2025-06-15",
    kind: "毕业音乐会",
    image: "concert-world-echo.webp",
    caption: "世界回声 · 演出现场",
    textCover: true,
    tracks: archiveVideos["world-echo-2025"],
    summary:
      "毕业的季节，再用一场合唱回应彼此。在歌声中留住校园的日常，也为各自的远方送行。",
  },
  {
    slug: "cloud-letter-2025",
    tracks: archiveVideos["cloud-letter-2025"],
    mediaNote: "原投稿按春、夏、秋、冬分为4段，曲目单据投稿简介整理。单曲时间点尚未提供，可选择篇章播放；尾声曲目列于节目单中。",
    programme: [{"section": "春日来信", "songs": ["茉莉", "天空", "轻涟", "如果可以", "这世界那么多人"]}, {"section": "夏日来信", "songs": ["Viva La Vida", "The Water Dance of Lluvia", "午后", "Over the Rainbow"]}, {"section": "秋日来信", "songs": ["新秋之歌", "奉献", "山中月", "阿妹", "花开忘忧"]}, {"section": "冬日来信", "songs": ["葡萄成熟时", "贝加尔湖畔", "雪花", "蒲公英"]}, {"section": "尾声 · 还有些话，想要告诉你", "songs": ["Amazing Grace", "想要的一定实现", "山高水长"]}],
    title: "云中来信",
    date: "2024-12-21",
    kind: "新年音乐会",
    summary:
      "在新年来临之际相聚，把一年的回忆与下一年的期待，写成一封有声音的信。",
  },
  {
    slug: "summer-record-2024",
    tracks: archiveVideos["summer-record-2024"],
    mediaNote: "按原投稿的28个分段收录，包含开场、分段曲目与结束片段。",
    title: "夏日留声机",
    date: "2024-06-16",
    kind: "二十周年专场",
    summary:
      "二十周年专场暨毕业音乐会。一路相伴的团友在这里重逢，让不同年份的声音唱进同一段旋律。",
  },
  {
    slug: "snow-2024",
    tracks: archiveVideos["snow-2024"],
    mediaNote: "收录12段合唱作品集锦。原投稿注明录制不完整，部分作品为片段。",
    title: "星夜·梦·雪",
    date: "2023-12-17",
    kind: "新年音乐会",
    summary:
      "冬日的舞台，承接一年的相聚与成长。用合唱迎接新年，也给校园留下温暖的回响。",
  },
  {
    slug: "distance-2023",
    tracks: archiveVideos["distance-2023"],
    mediaNote: "原投稿分为上半场、下半场与尾声，按这三个段落播放。",
    title: "期待的远方",
    date: "2023-06-18",
    kind: "毕业音乐会",
    summary: "把期待唱给远方，把感谢留给同行的人。一场属于毕业季的相聚。",
  },
  {
    slug: "summer-2022",
    tracks: archiveVideos["summer-2022"],
    mediaNote: "按原投稿的11个分段收录，部分分段包含多首作品。",
    title: "光音留夏",
    date: "2022-05-29",
    kind: "联合音乐会",
    summary: "东校园与南校园携手举办毕业季专场，让来自不同校园的声音相遇。",
  },
  {
    slug: "winter-2022",
    title: "致冬天",
    date: "2021-12-19",
    kind: "新年音乐会",
    summary:
      "以歌声相聚的冬天。2022新年音乐会，延续东团在岁末向校园送上音乐的传统。",
  },
  {
    slug: "zhongshan-love-2021",
    title: "中山情",
    date: "2021-11-13",
    kind: "音画诗剧",
    summary: "在中山大学建校97周年之际，音画诗剧《中山情》在康乐园上演。歌声与舞台共同讲述纪念与传承。",
    tracks: archiveVideos["zhongshan-love-2021"],
    mediaNote: "此投稿为整场演出录像。",
  },
  {
    slug: "friends-iii-2019",
    title: "东团和他的朋友们III",
    date: "2019-04-07",
    kind: "星海音乐厅专场",
    summary: "在星海音乐厅，与朋友们以合唱相聚。重听《红墙叹》《沧海行》《陌上桑》等作品，翻阅这场专场留下的声音。",
    tracks: archiveVideos["friends-iii-2019"],
    relatedTracks: archiveVideos["friends-ii-related"],
    mediaNote: "本场收录6段已核实影像，按资料提供顺序排列。《唱响新声》来自“东团和他的朋友们II”，在下方作为系列相关影像单独列出。",
  },
];
export const history = [
  {
    "year": "2004",
    "date": "10月17日",
    "title": "在东校园，有了自己的合唱团",
    "text": "东团于2004年10月17日成立。热爱歌唱的同学在这里相聚，开始一起排练、一起登台。"
  },
  {
    "year": "2008—2013",
    "date": "四次省级一等奖",
    "title": "把排练里的功夫，唱上赛场",
    "text": "2008年、2010年、2013年，东团分别获得广东省第二届、第三届、第四届大学生艺术展演一等奖；2011年6月，获得广东省教育系统合唱比赛一等奖。"
  },
  {
    "year": "2014",
    "date": "5月31日 · 8月",
    "title": "十周年的舞台，国际合唱节的奖牌",
    "text": "5月31日，东团举办成立十周年专场音乐会，也是中山大学历史上第一场合唱专场音乐会。8月，在第十二届中国国际合唱节获得成人混声组金奖、成人男声组铜奖。"
  },
  {
    "year": "2015",
    "date": "3月 · 5月2日",
    "title": "从台湾交流，到第一次登上星海",
    "text": "3月，应台北爱乐文教基金会、高雄中山大学邀请赴台湾交流，参演“纪念孙中山先生逝世90周年两岸合唱音乐会”。5月2日，首次在星海音乐厅举办“平凡之路青年梦想音乐会”。"
  },
  {
    "year": "2016",
    "date": "1月 · 国际合唱节",
    "title": "向老师学习，也试着唱出新风格",
    "text": "1月，国立台湾大学合唱团指挥连芳贝老师莅临指导，并开展寒假集训。同年，东团获得第十三届中国国际合唱节流行爵士组银奖。"
  },
  {
    "year": "2016—2019",
    "date": "三场“东团和他的朋友们”专场",
    "title": "在星海，和朋友们一起唱",
    "text": "“东团和他的朋友们”I至III共三场专场音乐会在星海音乐厅举行。自2016年起，东团累计超过500名成员参与音画诗剧《中山情》、音乐话剧《笃行》、央视音乐公开课等大型活动；东团也曾连续五年在星海音乐厅举办合唱专场音乐会。"
  },
  {
    "year": "2018",
    "date": "全国大学生艺术展演",
    "title": "把合声唱到全国舞台",
    "text": "东团获得第五届全国大学生艺术展演合唱组一等奖。从省级展演到全国展演，这份成绩为团员们共同的排练与登台留下了记录。"
  },
  {
    "year": "2020—2021",
    "date": "新年、毕业季与校庆",
    "title": "没有现场观众，也把毕业的歌唱完",
    "text": "2020年12月27日，举办2021新年音乐会。2021年6月，毕业音乐会“再回首”以无现场观众、线上播放的方式与大家见面；11月13日，参演中山大学97周年校庆音画诗剧《中山情》的合唱部分；12月19日，举办2022新年音乐会“致冬天”。同年，混声合唱《望春风》获得广东省第六届大学生艺术展演三等奖。"
  },
  {
    "year": "2022—2023",
    "date": "联合专场 · 校园演出",
    "title": "两座校园的声音，在毕业季相遇",
    "text": "2022年5月29日，东校园与南校园合办毕业季专场“光音留夏”；9月18日，参与中山大学2022级新生开学典礼《保卫黄河》合唱。2023年4月16日，参与中山大学第二十九届“百歌颂中华”文艺汇演；6月18日，举办毕业季专场“期待的远方”；12月17日，以“星夜·梦·雪”迎接2024年。"
  },
  {
    "year": "2024",
    "date": "6月16日 · 9月22日 · 12月21日",
    "title": "二十周年，留下一台“夏日留声机”",
    "text": "6月16日，二十周年专场暨2024毕业音乐会“夏日留声机”举行。9月22日，参演中山大学2024秋日音乐会；12月21日，举办2025新年音乐会“云中来信”。周年纪念、校园演出与岁末专场，串起了这一年的舞台记录。"
  },
  {
    "year": "2025—2026",
    "date": "毕业季与新年的约定",
    "title": "从“世界回声”，唱到“想要遇见你”",
    "text": "2025年6月15日，举办毕业音乐会“世界回声”；12月21日，举办2026新年音乐会“星河行旅”。2026年6月14日，毕业音乐会“想要遇见你”接续登场。每年12月迎新年、6月送别毕业团员，两场专场让不同年级的团员一起完成排练、走上舞台。"
  }
];
export const departments = [
  {
    name: "常务部",
    letter: "01",
    description: "把排练与演出之间的细节照顾妥当，让每一次相聚有序发生。",
  },
  {
    name: "宣传部",
    letter: "02",
    description: "用文字、设计与影像记录舞台，也让更多人听见东团。",
  },
  {
    name: "乐训部",
    letter: "03",
    description: "协助音乐排练与学习，让不同声部在细致的磨合中成为合唱。",
  },
];
export function dateLabel(date: string) {
  return date.replaceAll("-", ".");
}
const trackSchema = z.object({
  title: z.string().min(1),
  bvid: z.string().regex(/^BV[0-9A-Za-z]{10}$/),
  section: z.string(),
  duration: z.number().positive(),
  page: z.number().int().positive().optional(),
  cid: z.number().int().positive().optional(),
});
const performanceSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.string().min(1),
  summary: z.string().min(1),
  image: z.string().optional(),
  caption: z.string().optional(),
  tracks: z.array(trackSchema).min(1).optional(),
  relatedTracks: z.array(trackSchema).min(1).optional(),
  mediaNote: z.string().optional(),
  programme: z.array(z.object({section: z.string().min(1), songs: z.array(z.string().min(1)).min(1)})).optional(),
  textCover: z.boolean().optional(),
});
performances.forEach((item) => performanceSchema.parse(item));
if (new Set(performances.map((p) => p.slug)).size !== performances.length)
  throw new Error("Duplicate performance slug");
for (const item of performances) {
  const videos = [...(item.tracks ?? []), ...(item.relatedTracks ?? [])];
  if (new Set(videos.map((t) => `${t.bvid}:${t.page ?? 1}`)).size !== videos.length)
    throw new Error(`Duplicate video segment in ${item.slug}`);
}
