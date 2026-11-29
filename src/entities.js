/* Six individually composed body silhouettes. Arms, equipment and shadows are animated by the renderer. */
globalThis.TavernEntities = (() => {
  const bodies = {
    knight: [
      '.......rr.......','.......r........','.....oHHHHo.....','....oHhhhbbo....','....oHHhhbbo....','....okkkkkbo....','....oHjkjhbo....','.....oBBbbo.....',
      '...oHHaBaHbo....','..oHhhgHgHhbo...','..oHhBHHhBBbo...','..ohbBHhbbDbo...','..oBBGHhGbbbo...','...oBGgbgGbo....','....oBbBbbbo....',
      '....oHboHbbo....','....oHboHbo.....','....oHboHbo.....','...oBBboBBbo....','...oooo.oooo....'
    ],
    ranger: [
      '......ggd.......','....gggggdd.....','....gDhDggd.....','..oDDDDDDDdDo...','.ooddddddDDoo...','....osssso......','...osojsjso.....','...oddssddo.....',
      '....oddddo......','...oGaDdggo.....','..oGgDDaGgdo....','..oggDGgaDdo....','...ogGaDGdo.....','...oDDDGgdo.....','....odDdddo.....',
      '....oDooDo......','...oDd..Ddo.....','...oDd..Ddo.....','..oDdo..oDd.....','..oooo..oooo....'
    ],
    mage: [
      '......g.........','.....ogg........','.....oGGg.......','....oGGGgg......','...oGGGGGgo.....','...ogaaaago.....','.ooGGGGgggggoo..','....osjsjso.....',
      '....oHHHhho.....','...oGHHHhGgo....','...oGHhhHggdo...','..oGGgHgGGgdgo..','..oggGaGgGgdgo..','..oGgGagggddo...','..oGGGagGGgdo...',
      '.oGGgGaggGggdo..','.ogGGgagGgGGdo..','oGGGgGagggggddo.','oGGggGaaaggdddo.','ooooooooooooooo.'
    ],
    assassin: [
      '......oo........','.....oGgo.......','....oGGgdo......','...oGgkdddo.....','...oGkjkjdo.....','...ogkkkkdo.....','....odkkddo.....','...orrrrroo.....',
      '..oGGgDgGgo.....','..ogGDDGdgdoo...','..oGGgdggdddro..','...oGGdDDdrro...','...oGdaDDdoo....','...oDdgggdo.....','....oDDdddo.....',
      '...oDdDdddo.....','...oDdooDdo.....','..oDdo..oDdo....','..oDdo...oDdo...','..oooo...oooo...'
    ],
    cleric: [
      '.....oHHHo......','....oHHhHho.....','...oHHaaHHho....','...oHasssaho....','...oHsjsjHho....','...oHssssHho....','..oHHossHoHho...','..oHHaBaHHhho...',
      '..oHHHbHHhhHo...','.oHHHaHaHHhhho..','.oHHaaaaaaaaHo..','.ohhGGaGGHHhho..','..oHhGaGHHHho...','..oHHgaGHhHho...','..oHHgggHHHho...',
      '..oHhhgghhHho...','.oHHhhhhhhHHho..','.oHhhHhhhHhhhho.','.oHhhahhahhhho..','.ooooooooooooo..'
    ],
    beast: [
      '...o.......o....','...oH.....Ho....','...oHoo.ooHo....','....oHHHHHo.....','...oHhHHHhHo....','...oHHsJsHHo....','..oHHsjsjHHHo...','..ooHsHsHHoHo...',
      '.oHHrHrhhrrHHoo.','oHHrgDrgDgrrHHho','oHhrgGDrgDgrHhho','.oHdrgGGrgDgHHoo','..ooDDgraDrDo...','...oDgDgDgDdo...','...oGgGrgDGdo...',
      '...oGgdDgGddo...','...oDgo.oDgdo...','..oDgdo.oDgddo..','..oHHdo.oHHddo..','..ooooo.oooooo..'
    ]
  };
  const fabrics = {
    knight: ['#7b5e41','#403329','#ac835d','#542f33'],
    ranger: ['#60704a','#343e2a','#9da675','#653835'],
    mage: ['#77506f','#493047','#9f78a1','#7a4448'],
    assassin: ['#3f5764','#222e37','#768e99','#925659'],
    cleric: ['#a99970','#6d5545','#e0c892','#813f49'],
    beast: ['#785940','#5c3f31','#ab8260','#872d36']
  };

  function hero(id, gilt, sprite) {
    const [body, dark, high, red] = fabrics[id];
    const gold = gilt ? '#ffe6a2' : '#c8a778';
    return sprite(bodies[id], {
      o:'#141018', r:red, a:gold, D:'#403138', d:dark,
      H:id==='knight'?'#9ba5aa':'#d4c6b0', h:id==='knight'?'#6e7b84':'#a09282',
      B:'#62636a', b:'#4b4b56', k:'#1c2030', j:'#eed0a2', J:'#bc8060',
      s:'#b7856b', G:high, g:body
    });
  }

  const monsters={
    fly:[
      '..o.......o.....','.oqo.....oqo....','oqAo.....oAqo...','oqAoo...ooAqo...','oqAAo.k.oAAqo...','.oqAooqooAqo....',
      '..oooqLqooo.....','....oqoLqo......','...oqqLqqqo.....','...oAqqqAqo.....','..oqoooooqo.....','..oo.....oo.....',
    ],
    ghost:[
      '.......oo.......','......oCCo......','.....oCchCo.....','....oChhhcCo....','...oCchkhhcCo...','...oChjhkjhCo...',
      '...oCCkkkkCCo...','..oCCchhcCCco...','..oCchhhccCCo...','..oChchhcCCo....','...oChcccCo.....','....oChcCo......',
      '...ooCccCo......','..oooCCoo.......','..o.oCo.........','.....oo.........',
    ],
    priest:[
      '......oAo.......','.....oAAAo......','....oAAjAAo.....','....oAAqAAo.....','....oAkjkAo.....','...oAAkkkAAo....',
      '...oAAAAAAAo....','..oAALqLAAAo.o..','..oqALjLAAqo.k..','..oqAAAAqAqo.j..','...oAALAqqo.LqL.',
      '...oAALAqqo..k..','..oAALAAqqo..k..','..oqALAAAqo..k..','..oqAAqqqqo..k..','.oooooooooo..o..',
    ]
  };
  function monster(id,sprite){
    return sprite(monsters[id],{
      o:'#14111b',q:'#3b394d',A:id==='priest'?'#5d6747':'#704b66',
      L:id==='priest'?'#acb07a':'#cc8593',j:id==='priest'?'#d1eeaf':'#cfe4f5',
      k:'#161a20',C:'#536882',c:'#7892a4',h:'#98b4c2'
    });
  }
  return Object.freeze({ hero, monster });
})();
