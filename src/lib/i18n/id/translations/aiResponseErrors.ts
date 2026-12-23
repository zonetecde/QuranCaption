export default {
	aiResponseErrors: {
		array: '{field} harus berupa larik.',
		integers: '{field} hanya boleh berisi bilangan bulat.',
		bounds: 'Indeks {index} di {field} berada di luar batas.',
		invalidRange: 'Entri tidak valid dalam ranges.',
		invalidUnits: 'Rentang unit {start}–{end} tidak valid.',
		missingWord: 'Indeks kata Arab {index} tidak ditemukan.',
		missingArray: 'Larik {field} tidak ada dalam respons AI.',
		invalidSegment: 'Segmen tidak valid dalam respons AI.',
		invalidIndex: 'Indeks segmen tidak valid di kolom {field}.',
		duplicateSegment: 'Segmen {index} muncul dua kali dalam respons AI.',
		unexpectedSegment: 'Segmen {index} tidak diminta dalam respons AI.',
		segmentError: 'Segmen {index}: {message}',
		missingSegment: 'Segmen {index} tidak ada dalam respons AI.',
		missingTranslation: 'Terjemahan segmen {index} tidak ditemukan.',
		invalidVerse: 'Ayat tidak valid dalam respons AI.',
		invalidVerseKey: 'Nilai verseKey tidak valid dalam respons AI.',
		duplicateVerse: 'Ayat {verse} muncul dua kali dalam respons AI.',
		noSegments: 'Larik segments tidak ada untuk ayat {verse}.',
		unexpectedVerse: 'Ayat {verse} tidak diminta dalam respons AI.',
		missingVerse: 'Ayat {verse} tidak ada dalam respons AI.',
		invalidSegments: 'Segmen ayat {verse} tidak valid.',
		segmentCount: 'Jumlah segmen ayat {verse}: diharapkan {expected}, diterima {actual}.',
		unexpectedIndex: 'Ayat {verse}: indeks segmen {index} tidak sesuai.',
		duplicateIndex: 'Ayat {verse}: indeks segmen {index} duplikat.',
		emptyText: 'Ayat {verse}, segmen {index}: teks kosong.',
		missingSegments: 'Beberapa segmen ayat {verse} tidak ada dalam respons AI.',
		review: 'Segmen ditandai “{label}” untuk ditinjau.',
		extraWords:
			'Ayat {verse}, segmen {index}: kata yang tidak ada dalam terjemahan asli ({words}).{notice}',
		disconnected:
			'Ayat {verse}, segmen {index}: tidak ada teks berurutan yang cocok dalam terjemahan asli.{notice}',
		overlap:
			'Ayat {verse}: segmen Arab {left} dan {right} tumpang tindih, tetapi terjemahannya tidak.',
		incomplete:
			'Ayat {verse}, segmen {index}: beberapa kata dari terjemahan asli hilang setelah segmen digabungkan.{notice}',
		notObject: 'Respons AI bukan objek JSON.',
		missingItems: 'Respons AI tidak memuat larik items.',
		invalidItem: 'Respons AI berisi elemen yang tidak valid.',
		unexpectedId: 'Respons AI berisi ID takarir {id} yang tidak diharapkan atau duplikat.',
		invalidFreeTexts: 'Takarir {id}: kolom teks bebas tidak valid.',
		invalidCitation: 'Takarir {id}: data kutipan tidak valid.',
		citationMismatch: 'Takarir {id}: penanda kutipan tidak sesuai dengan sumber.',
		invalidQuranRange: 'Takarir {id}: data rentang ayat Al-Qur’an tidak valid.',
		quranRangeMismatch:
			'Takarir {id}: rentang ayat Al-Qur’an tidak sesuai dengan potongan ayat yang bisa diedit.',
		missingSubtitle: 'Takarir {id}: tidak ada dalam respons AI.'
	}
} as const;
