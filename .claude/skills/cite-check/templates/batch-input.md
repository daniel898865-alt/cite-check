# 일괄 점검 입력 / Batch input — {{원고 이름}}

`/cite-check --batch <이 파일>`로 실행합니다. 행마다 문장 하나와 그 문장에 붙인 원문을 적습니다.
원문 칸에는 PDF 경로·DOI·링크를 `;`로 구분해 적습니다. 공백이 있는 경로는 따옴표로 감쌉니다.
(Run with `/cite-check --batch <this file>`. One claim per row; separate sources with `;`.)

| ID | 문장 | 원문 |
|---|---|---|
| C01 | 예: A시 공립 초등학교 30개교 비교에서 차양 설치 학교의 교실당 냉방 전력은 미설치 학교 대비 12% 감소했다. | tests/cases/sources/C5.md |
| C02 | 예: 약 X는 40–65세 1기 고혈압 성인의 12주 수축기 혈압을 위약보다 약 8 mmHg 더 낮췄다. | eval/sources/M1.md |
