// 動作確認用の一般的なビジネス英単語（例文は自作。書籍の内容ではありません）
(function () {
  const TV = (globalThis.TV = globalThis.TV || {});
  TV.SAMPLE_CSV = `no,word,pos,meaning,phrase,phrase_ja,derivatives,synonyms,note,ipa
1,negotiate,動,交渉する,We need to negotiate with the landlord next week.,来週、家主と交渉する必要がある。,negotiation(名)交渉|negotiator(名)交渉者|negotiable(形)交渉の余地がある,bargain(動)値段の交渉をする,サンプル,nɪˈɡoʊʃieɪt
2,purchase,動,購入する,Our team purchased three new printers.,私たちのチームは新しいプリンターを3台購入した。,purchaser(名)購入者,buy(動)買う|acquire(動)手に入れる,サンプル,ˈpɝːtʃəs
3,postpone,動,延期する,They postponed the picnic because of rain.,彼らは雨のためピクニックを延期した。,postponement(名)延期,delay(動)遅らせる|put off(動)延期する,サンプル,poʊstˈpoʊn
4,recruit,動,採用する,The shop is recruiting two part-time clerks.,その店はパート店員を2人採用しようとしている。,recruitment(名)採用|recruiter(名)採用担当者,hire(動)雇う|employ(動)雇用する,サンプル,rɪˈkruːt
5,budget,名,予算,The travel budget was cut in half.,出張の予算が半分に減らされた。,budgetary(形)予算の,,サンプル,ˈbʌdʒɪt
6,invoice,名,請求書,I found a mistake in this invoice.,この請求書に間違いを見つけた。,,bill(名)請求書,サンプル,ˈɪnvɔɪs
7,warehouse,名,倉庫,The warehouse is ten minutes from the station.,その倉庫は駅から10分の所にある。,warehousing(名)倉庫業務,storehouse(名)貯蔵庫,サンプル,ˈwerhaʊs
8,reliable,形,信頼できる,She is the most reliable person in our office.,彼女は職場で最も頼りになる人だ。,reliability(名)信頼性|rely(動)頼る|reliably(副)確実に,dependable(形)頼りになる|trustworthy(形)信用できる,サンプル,rɪˈlaɪəbəl
9,annual,形,年に一度の,Our annual garden party is in May.,年に一度の園遊会は5月にある。,annually(副)毎年,yearly(形)年1回の,サンプル,ˈænjuəl
10,promptly,副,すぐに,Kenji promptly answered every question.,ケンジはすべての質問にすぐ答えた。,prompt(形)迅速な|promptness(名)迅速さ,immediately(副)直ちに|quickly(副)素早く,サンプル,ˈprɑːmptli
`;
  TV.sampleWords = () =>
    TV.csv.readWords(TV.SAMPLE_CSV).items.map(({ fields }) => ({ id: TV.newId(), ...TV.csv.emptyWord(), ...fields, sample: true }));
})();
