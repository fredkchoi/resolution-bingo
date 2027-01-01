import { describe, expect, it } from "vitest";
import { findAlike, pairKey } from "./alike";

const how = (a: string, b: string) => findAlike([a, b])[0]?.how ?? null;

describe("findAlike", () => {
  it("catches the same words, whatever the capitals, spaces and punctuation", () => {
    for (const [a, b] of [["Drink water", "drink  water."], ["Visit grandma!", "visit Grandma"], ["Don\u2019t smoke", "don't smoke"], ["每天喝水", "每天喝水。"], ["Café trip", "cafe trip"]]) expect(how(a, b), a).toBe("same");
  });
  it("catches light rewording", () => {
    for (const [a, b] of [
      ["Drink more water", "Drink water every day"],
      ["Read 12 books", "Read twelve books this year"],
      ["Cook a new recipe each week", "Try cooking new recipes"],
      ["Call mom weekly", "Call my mom every week"],
      ["Meditate", "Meditate every day"],
      ["Go to the dentist", "Dentist"],
      ["Learn to play the piano", "Play the piano, learn it"],
      ["Floss before bedtime", "Floss before bedtmie"],
      ["Organize the garage", "Orgnaize garage"],
      ["Stop biting nails", "Quit biting my nails"],
      ["Go to the gym 3 times a week", "Gym three times per week"],
      ["Run more 🏃", "Run every week"],
      ["Read a book a month", "Read one book each month"],
      ["Take the kids camping", "Go camping with the kids"],
    ]) expect(how(a, b), `${a} / ${b}`).toBe("alike");
  });
  it("leaves different goals alone, including steps up", () => {
    for (const [a, b] of [
      ["Run a 5K", "Run a 10K"],
      ["Read 12 books", "Read 24 books"],
      ["Run a 5K", "Run a marathon"],
      ["Visit Japan", "Visit Korea"],
      ["Call mom weekly", "Call dad weekly"],
      ["Learn Spanish", "Learn guitar"],
      ["Eat vegetables", "Stop eating vegetables at night"],
      ["Save $1,000", "Save $5,000"],
      ["Go to bed by 11", "Go to bed by 10"],
      ["Cook dinner for friends", "Cook dinner for the family"],
      ["Watch less TV", "Watch the sunrise"],
      ["Take a pottery class", "Take a dance class"],
      ["Clean the kitchen", "Clean the garage"],
      ["Each day", "Every week"],
      ["", ""],
      ["!!", "?"],
      ["学中文", "学日文"],
      ["Call grandma once a week", "Call grandpa once a week"],
      ["Visit Ireland", "Visit Iceland"],
      ["每天学中文", "每天学日文"],
      ["减肥五公斤", "减肥十公斤"],
      ["Read a book", "Read 12 books"],
      ["Go to a concert", "Go to 5 concerts"],
      ["Make my bed every day", "Go to bed by 11"],
      ["Make my bed", "Go to bed"],
      ["Work out more", "Work less"],
      ["Drink less coffee", "Drink more coffee"],
      ["Learn 🎸", "Learn 🎹"],
      ["Learn C++", "Learn C#"],
      ["हिंदी सीखना", "हिंदू सीखना"],
      ["Save 1.5 months of pay", "Save 15 months of pay"],
    ]) expect(how(a, b), `${a} / ${b}`).toBeNull();
  });
  it("says which ones, and finds every pair in a group of three", () => {
    expect(findAlike(["Drink water", "", "Read", "drink more water", "DRINK WATER"])).toEqual([{ a: 0, b: 3, how: "alike" }, { a: 0, b: 4, how: "same" }, { a: 3, b: 4, how: "alike" }]);
  });
  it("names a pair the same way round or not", () => {
    expect(pairKey("Drink water", "Read!")).toBe(pairKey("read", "drink  Water"));
  });
});
