import tracks from "./videos-2026.json";
import archiveVideos from "./videos-archive.json";
import type { Track } from "./video";
import { z } from "astro/zod";
export const site = {
  name: "中山大学合唱团（东校园）",
  short: "中大东团",
  introduction:
    "从2004年的第一次相聚，到一场场新年与毕业音乐会，我们因歌唱相识，在排练中磨合，在舞台上彼此照亮。这里是学习合唱的地方，也是热爱音乐的同学共同的家。",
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
  textCover?: boolean;
};
export const performances: Performance[] = [
  {
    slug: "meet-you-2026",
    title: "想要遇见你",
    date: "2026-06-13",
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
    year: "2004",
    date: "10月17日",
    title: "在东校园，唱响第一声",
    text: "东校园启用之初，一批学生社团与艺术团队成立。东团也在这个秋天开始了自己的故事，让热爱歌唱的同学有了相聚的地方。",
  },
  {
    year: "2008—2013",
    date: "成长与积累",
    title: "把热爱，练成默契",
    text: "排练与演出成为校园生活的一部分。东团在广东省大学生艺术展演等舞台上积累经验，逐步拓展合唱的表达。",
  },
  {
    year: "2014",
    date: "5月31日",
    title: "第一个十年，一场专属音乐会",
    text: "成立十周年专场音乐会举行。舞台记录下十年的成长，也为此后的专场音乐会传统写下重要一页。",
  },
  {
    year: "2015",
    date: "交流与登台",
    title: "让声音，走向更远的地方",
    text: "东团参与台湾交流演出，并于5月2日在星海音乐厅举办“平凡之路青年梦想音乐会”。不同舞台带来新的相遇与聆听。",
  },
  {
    year: "2016—2019",
    date: "东团和他的朋友们",
    title: "与朋友们，一起唱",
    text: "“东团和他的朋友们”系列专场在星海音乐厅陆续举行。团员也参与《中山情》《笃行》等演出，在合唱之外探索更多舞台表达。",
  },
  {
    year: "2021—2023",
    date: "延续与重聚",
    title: "不变的是，相聚的理由",
    text: "从“致冬天”“光音留夏”到“期待的远方”，新年与毕业季的音乐会继续书写东团的日常。每一次登台，都由排练、组织与幕后协作共同完成。",
  },
  {
    year: "2024",
    date: "6月16日",
    title: "二十周年，夏日留声",
    text: "二十周年专场音乐会“夏日留声机”举行。有爱、专业、传承，不只是一句口号，也在新老团员的相聚和一代代交接中延续。",
  },
  {
    year: "2025—2026",
    date: "故事仍在继续",
    title: "把回声，唱给下一次相遇",
    text: "“云中来信”“世界回声”“星河行旅”与“想要遇见你”，串联起新年和毕业季。新的团员加入，熟悉的团友走向远方，而歌声仍在继续。",
  },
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
