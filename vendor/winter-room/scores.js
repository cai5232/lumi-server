// 每小节一个和弦。旋律每格半拍，- 延音，. 休止。可以直接在 plan.js 写同样的对象。
window.scores = {
  midnight: {
    title:'分你一只耳机', style:'慢拍 R&B · 电钢琴', bpm:72, beats:4, swing:.16, voice:'keys', rhythm:'soul',
    chords:['F2 A3 C4 E4 G4','E2 G3 B3 D4 G4','D2 F3 A3 C4 E4','G2 F3 A3 B3 D4',
            'F2 A3 C4 E4 G4','E2 G3 C4 D4 G4','D2 F3 A3 C4 E4','G2 F3 B3 D4 A4'],
    melody:['. . A4 C5 E5 - D5 C5','B4 - . G4 D5 - . .','A4 C5 . E5 - C5 A4 G4','B4 - A4 - . . G4 A4',
            'C5 - . A4 G4 - E4 G4','B4 C5 D5 - G5 - E5 -','E5 - D5 C5 . A4 C5 -','B4 - . A4 G4 - . .']
  },
  bells: {
    title:'驯鹿踏过屋顶', style:'圣诞圆舞曲 · 八音盒', bpm:110, beats:3, voice:'bell', rhythm:'waltz',
    chords:['D3 F#4 A4 D5','A2 E4 A4 C#5','B2 F#4 B4 D5','F#2 A3 C#4 F#4',
            'G2 B3 D4 G4','D3 A3 D4 F#4','A2 G3 C#4 E4','D3 F#3 A3 D4',
            'B2 D4 F#4 B4','F#2 C#4 F#4 A4','G2 B3 D4 G4','D3 A3 D4 F#4',
            'G2 B3 D4 G4','E3 G3 B3 E4','A2 E4 G4 C#5','D3 F#4 A4 D5'],
    melody:['F#5 A5 . F#5 E5 D5','C#5 - E5 - A4 -','D5 F#5 B5 - A5 F#5','C#5 - . A4 C#5 -',
            'B4 D5 G5 - F#5 E5','F#5 - D5 - A4 -','B4 C#5 E5 G5 F#5 E5','D5 - - . A4 C#5',
            'D5 F#5 A5 - F#5 D5','C#5 - A4 - C#5 -','D5 E5 G5 B5 A5 G5','F#5 - A5 - . .',
            'G5 - D5 B4 D5 -','E5 - G5 F#5 E5 D5','C#5 E5 A5 - G5 E5','D5 - - - . .']
  },
  frost: {
    title:'雪落在第七扇窗', style:'冬夜氛围 · 柔音与钟琴', bpm:60, beats:4, voice:'chime', rhythm:'drift',
    chords:['C3 G3 D4 E4','A2 E3 C4 G4','F2 C3 A3 E4','G2 D3 A3 B3',
            'E2 B3 D4 G4','F2 C3 G3 A3','D2 A3 C4 F4','G2 D3 G3 C4'],
    melody:['E5 - - . . G5 - .','C5 - - - . . B4 .','A4 - C5 - . E5 - .','. . D5 - - - . .',
            'B4 - . . D5 - G5 -','A5 - - G5 E5 - . .','F5 - E5 D5 - . A4 -','C5 - - - . . . .']
  }
};
