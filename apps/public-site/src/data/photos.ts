export const moments = {
  stage: {
    src: "concert-conductor.webp",
    width: 576,
    height: 384,
    caption: "指挥与团员在舞台上共同演出。",
  },
  group: {
    src: "concert-group.jpg",
    width: 960,
    height: 640,
    caption: "2026年毕业音乐会「想要遇见你」演出合影。",
  },
  birthday: {
    src: "birthday-gathering-1280.webp",
    full: "birthday-gathering-2560.webp",
    responsive: "birthday-gathering",
    width: 1280,
    height: 853,
    caption: "生日会里，团员们围坐在一起庆祝。",
  },
  candles: {
    src: "birthday-candles-1280.webp",
    full: "birthday-candles-2560.webp",
    responsive: "birthday-candles",
    width: 1280,
    height: 853,
    caption: "生日会上的烛光与祝福。",
  },
  cake: {
    src: "birthday-cake-1280.webp",
    full: "birthday-cake-2560.webp",
    responsive: "birthday-cake",
    width: 1280,
    height: 853,
    caption: "写着「中大东团，喜欢您来」的生日蛋糕。",
  },
  preparing: {
    src: "birthday-preparing-1280.webp",
    full: "birthday-preparing-2560.webp",
    responsive: "birthday-preparing",
    width: 1280,
    height: 853,
    caption: "为生日蛋糕插上蜡烛。",
  },
  outing: {
    src: "outing-group-1280.webp",
    full: "outing-group-2560.webp",
    responsive: "outing-group",
    width: 1280,
    height: 853,
    caption: "一次外出演出后，团员们留下的合影。",
  },
};
export type PhotoData = {
  src: string;
  full?: string;
  responsive?: string;
  width: number;
  height: number;
  caption: string;
};
