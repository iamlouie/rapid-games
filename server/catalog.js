// `query` pins a specific well-known recording so the preview matches the title.
export const CATALOG = {
  easy: [
    { title: 'Jingle Bells', query: 'Jingle Bells Bing Crosby' },
    { title: 'Silent Night', aliases: ['Stille Nacht'], query: 'Silent Night Frank Sinatra' },
    { title: 'Rudolph the Red-Nosed Reindeer', aliases: ['Rudolph'], query: 'Rudolph the Red-Nosed Reindeer Gene Autry' },
    { title: 'Frosty the Snowman', aliases: ['Frosty'], query: 'Frosty the Snowman Jimmy Durante' },
    { title: 'Deck the Halls', query: 'Deck the Halls Nat King Cole' },
    { title: "Santa Claus Is Comin' to Town", aliases: ['Santa Claus Is Coming to Town'], query: 'Santa Claus Is Coming to Town Bruce Springsteen' },
    { title: 'We Wish You a Merry Christmas', query: 'We Wish You a Merry Christmas Pentatonix' },
    { title: 'Joy to the World', query: 'Joy to the World Whitney Houston' },
    { title: 'O Christmas Tree', aliases: ['O Tannenbaum'], query: 'O Christmas Tree Pentatonix' },
    { title: 'Up on the Housetop', query: 'Up on the Housetop Carole King' },
  ],
  medium: [
    { title: 'Last Christmas', query: 'Last Christmas Wham' },
    { title: 'All I Want for Christmas Is You', query: 'All I Want for Christmas Is You Mariah Carey' },
    { title: 'Let It Snow', aliases: ['Let It Snow! Let It Snow! Let It Snow!'], query: 'Let It Snow Dean Martin' },
    { title: 'Winter Wonderland', query: 'Winter Wonderland Bing Crosby' },
    { title: 'The Twelve Days of Christmas', aliases: ['12 Days of Christmas', 'Twelve Days of Christmas'], query: 'The Twelve Days of Christmas Pentatonix' },
    { title: 'Jingle Bell Rock', query: 'Jingle Bell Rock Bobby Helms' },
    { title: "Rockin' Around the Christmas Tree", aliases: ['Rocking Around the Christmas Tree'], query: 'Rockin Around the Christmas Tree Brenda Lee' },
    { title: 'Feliz Navidad', query: 'Feliz Navidad Jose Feliciano' },
    { title: 'Wonderful Christmastime', query: 'Wonderful Christmastime Paul McCartney' },
    { title: 'Merry Christmas Baby', query: 'Merry Christmas Baby Johnny Mathis' },
  ],
  hard: [
    { title: 'O Come All Ye Faithful', aliases: ['Adeste Fideles', 'O Come, All Ye Faithful'], query: 'O Come All Ye Faithful Pentatonix' },
    { title: 'God Rest Ye Merry Gentlemen', aliases: ['God Rest You Merry Gentlemen'], query: 'God Rest Ye Merry Gentlemen Pentatonix' },
    { title: 'Carol of the Bells', query: 'Carol of the Bells Pentatonix' },
    { title: 'Do You Hear What I Hear?', aliases: ['Do You Hear What I Hear'], query: 'Do You Hear What I Hear Whitney Houston' },
    { title: 'The Little Drummer Boy', aliases: ['Little Drummer Boy'], query: 'The Little Drummer Boy Harry Simeone Chorale' },
    { title: 'O Holy Night', aliases: ['Cantique de Noel'], query: 'O Holy Night Celine Dion' },
    { title: 'The First Noel', aliases: ['The First Nowell', 'First Noel'], query: 'The First Noel Mannheim Steamroller' },
    { title: 'Hark! The Herald Angels Sing', aliases: ['Hark the Herald Angels Sing', 'Hark the Herald Angels'], query: 'Hark The Herald Angels Sing Mariah Carey' },
    { title: 'O Come, O Come Emmanuel', aliases: ['Veni Veni Emanuel'], query: 'O Come O Come Emmanuel Pentatonix' },
    { title: 'Angels We Have Heard on High', query: 'Angels We Have Heard on High Pentatonix' },
  ],
}

export const DIFFICULTIES = Object.keys(CATALOG)
export const MULTIPLIER = { easy: 1, medium: 2, hard: 3 }
