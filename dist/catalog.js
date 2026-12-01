const starters = [
  ['4NRXx6U8ABQ','Blinding Lights','The Weeknd','After Hours','R&B/Soul',200],
  ['pFptt7Cargc','Let It Happen','Tame Impala','Currents','Alternative',467],
  ['dX3k_QDnzHE','Midnight City','M83',"Hurry up, We're Dreaming",'Rock',244],
  ['a5uQMwRMHcs','Instant Crush','Daft Punk & Julian Casablancas','Random Access Memories','Pop',338],
  ['xarC5jAiO7w','A Moment Apart','ODESZA','A Moment Apart','Electronic',234]
];

export default starters.map(([video,title,artist,album,genre,duration])=>({
  id:'youtube:'+video,platform:'youtube',video,title,artist,album,genre,duration,
  url:'https://www.youtube.com/watch?v='+video,cover:'https://i.ytimg.com/vi/'+video+'/hqdefault.jpg'
}));
