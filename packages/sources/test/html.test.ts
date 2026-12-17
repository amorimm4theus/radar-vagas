import { describe, expect, it } from "vitest";
import { htmlToText } from "../src/html.js";

describe("htmlToText", () => {
  it("remove tags, converte listas e entidades", () => {
    expect(
      htmlToText("<p>Olá&nbsp;<b>mundo</b> &amp; cia</p><ul><li>PHP</li><li>Vue</li></ul>"),
    ).toBe("Olá mundo & cia\n\n- PHP\n- Vue");
  });
  it("trata HTML escapado (Greenhouse) e entidades numéricas", () => {
    expect(htmlToText("&lt;div&gt;a&#39;b &#x41;&lt;/div&gt;")).toBe("a'b A");
  });
  it("descarta script e style", () => {
    expect(htmlToText("<style>x{}</style>ok<script>alert(1)</script>")).toBe("ok");
  });
});
