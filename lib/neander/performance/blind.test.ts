import test from "node:test";
import assert from "node:assert/strict";
import { fitJosa, hostOf, keepUrls, makeMask, quickHash, shuffled } from "./blind";

// 실제 이름 대신 만든 이름 — 받침 있는 것 · 없는 것
const PEOPLE = [
  { id: "1", name: "홍길동", aliases: ["gildong"] },
  { id: "2", name: "박보라" },
  { id: "3", name: "최민수" },
  { id: "4", name: "한가람" },
];

test("이름 · 부르는 이름 · 영문 아이디를 모두 가린다", () => {
  const m = makeMask(PEOPLE, "s");
  const out = m.hide("홍길동이 만들고 보라가 고쳤다. github.com/gildong-dev, 길동님 확인");
  assert.ok(!/홍길동|길동|보라|gildong/i.test(out), out);
});
test("가린 뒤에는 조사로 이름 끝을 짐작할 수 없다", () => {
  const m = makeMask(PEOPLE, "s");
  assert.equal(m.hide("홍길동이 정하고 박보라가 만들었다").replace(/P\d/g, "P"), "P가 정하고 P가 만들었다");
  assert.equal(m.show(m.hide("홍길동은 박보라와 최민수를 도왔다")), "홍길동은 박보라와 최민수를 도왔다");
});
test("이름을 띄어 쓰거나 직함을 붙여 쓰거나 성과 직함만 적어도 가린다", () => {
  const m = makeMask(PEOPLE, "s");
  for (const t of ["홍 길동 대표가 정함", "길동이가 만든 것", "보라이사 확인", "민수대표님께", "가람한테 물어봄", "(길동)", "최민수·한가람"]) {
    const out = m.hide(t);
    assert.ok(!/길동|보라|민수|가람/.test(out), `${t} → ${out}`);
  }
  assert.equal(m.hide("박 대표가 정함"), "○ 대표가 정함");
  assert.equal(m.hide("이 대표 상품"), "이 대표 상품");
});
test("글 속의 주소와 메일은 어디 것인지만 남긴다", () => {
  const out = makeMask(PEOPLE, "s").hide("https://gildong-shop.vercel.app/a?b=1 와 github.com/gildong/x 를 hong.gd@example.com 으로 보냄");
  assert.ok(!/gildong|hong|example\.com|\?b/i.test(out), out);
  assert.match(out, /배포된 웹 주소/);
  assert.match(out, /github 저장소/);
  assert.match(out, /메일 주소/);
});
test("이름 뒤에 「으로 · 측 · 쪽 · 뿐」이 붙어도 가리고, 이름 끝에 받침이 있는지 드러나지 않는다", () => {
  const m = makeMask(PEOPLE, "s");
  const bare = (t: string) => m.hide(t).replace(/P\d/g, "P");
  assert.equal(bare("담당을 길동으로 바꿈"), "담당을 P로 바꿈");
  assert.equal(bare("가람으로부터 받음"), "P로부터 받음");
  assert.equal(bare("길동측 자료, 보라쪽 화면, 한 사람은 길동뿐"), "P측 자료, P쪽 화면, 한 사람은 P뿐");
  // 받침이 있는 이름과 없는 이름으로 같은 말을 적으면 가린 글도 같다
  for (const [a, b] of [["길동이가 만든 것", "보라가 만든 것"], ["길동이는", "보라는"], ["길동이랑 함께", "보라랑 함께"], ["길동이었다", "보라였다"], ["길동과는 따로", "보라와는 따로"], ["길동이라고 적음", "보라라고 적음"], ["길동으로서", "보라로서"]]) {
    assert.equal(bare(a), bare(b), `${a} / ${b}`);
  }
  assert.equal(bare("길동과장과 보라이사"), "P과장과 P이사");
});
test("이름 뒤에 「입니다 · 임 · 인데 · 에 · 팀」이나 부대표 · 총괄이 바로 붙어도 가린다", () => {
  const m = makeMask(PEOPLE, "s");
  for (const t of ["담당은 길동입니다", "담당은 보라임", "길동인데 바꿈", "민수에 따르면", "보라팀 자료", "보라총괄 확인", "가람부대표님께", "가람 부대표가"]) assert.ok(!/길동|보라|민수|가람/.test(m.hide(t)), `${t} → ${m.hide(t)}`);
  assert.equal(m.hide("홍 부대표가 정함"), "○ 부대표가 정함");
  // 뒤에 다른 글자가 이어지면 낱말이다
  assert.equal(m.hide("가람에너지와 보라임대"), "가람에너지와 보라임대");
});
test("정리할 글에서는 주소만 그대로 두고 이름을 가린다 — https 를 빼고 적은 저장소와 배포 주소도", () => {
  const m = makeMask(PEOPLE, "s");
  const text = "길동이 github.com/gildong/shop 과 gildong-shop.vercel.app/a 에 올림. https://example.com/x?y=1 도 봄";
  const out = keepUrls(text, m.hide);
  for (const u of ["github.com/gildong/shop", "gildong-shop.vercel.app/a", "https://example.com/x?y=1"]) assert.ok(out.includes(u), out);
  assert.ok(!out.includes("길동"), out);
  assert.ok(!/gildong/.test(m.hide(text)), m.hide(text));
});
test("낱말 속에 우연히 든 글자는 그대로 둔다", () => {
  assert.equal(makeMask(PEOPLE, "s").hide("보라색 화면과 민수용 제품"), "보라색 화면과 민수용 제품");
});
test("답의 번호를 이름으로 돌리고 조사도 맞춘다", () => {
  const m = makeMask(PEOPLE, "seed");
  const g = m.code("1");
  const s = m.code("2");
  assert.equal(m.show(`${g}는 기획, ${s}이 제작. ${g}와 ${s}을 확인`), "홍길동은 기획, 박보라가 제작. 홍길동과 박보라를 확인");
  assert.equal(m.show("P12 는 그대로"), "P12 는 그대로");
  assert.equal(m.id(g), "1");
});
test("직원 이름도 가리고, 답에서는 되돌린다", () => {
  const m = makeMask(PEOPLE, "s", ["강바다", "윤하늘"]);
  const out = m.hide("강바다(직원)가 설치하고 하늘 님이 포장했다. 넓은 바다와 하늘색");
  assert.ok(!/강바다|윤하늘|하늘 님/.test(out), out);
  assert.ok(out.includes("직원A") && out.includes("직원B") && out.includes("하늘색"), out);
  assert.equal(m.show("직원A이 설치, 직원B 포장"), "강바다가 설치, 윤하늘 포장");
});
test("같은 씨앗은 같은 순서, 씨앗이 다르면 골고루 섞인다", () => {
  assert.deepEqual(shuffled([1, 2, 3, 4], "a"), shuffled([1, 2, 3, 4], "a"));
  const first = new Map<number, number>();
  for (let i = 0; i < 4000; i++) {
    const v = shuffled([1, 2, 3, 4], `t${i}`)[0];
    first.set(v, (first.get(v) ?? 0) + 1);
  }
  for (const n of first.values()) assert.ok(n > 850 && n < 1150, String([...first]));
  assert.notEqual(quickHash("a"), quickHash("b"));
});
test("조사 · 주소", () => {
  assert.equal(fitJosa("한가람", "로"), "으로");
  assert.equal(fitJosa("최민수", "은"), "는");
  assert.equal(hostOf("https://github.com/x/y"), "github 저장소");
});
