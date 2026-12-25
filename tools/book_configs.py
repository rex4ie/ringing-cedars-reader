"""Per-book metadata and chapter map for tools/build_book.py.

Pages are 1-based PDF page numbers of the source scan. Each chapter entry is
(title, kind, start_page); a chapter runs until the page before the next entry
(or `last_page`). `kind` is 'front' | 'chapter' | 'back' and drives how the
reader labels and numbers the chapter.

Unlisted pages (cover, title, contents, series list) are never transcribed and
never appear in the reader.
"""

BOOKS = {
    "anastasia": {
        "order": 1,
        "first_page": 6,
        "last_page": 209,
        "chapters": [
            ("Epigraph", "front", 6),
            ("Translator's Preface", "front", 7),
            ("The ringing cedar", "chapter", 12),
            ("Encounter", "chapter", 27),
            ("Beast or Man?", "chapter", 32),
            ("Who are they?", "chapter", 35),
            ("A forest bedroom", "chapter", 40),
            ("Anastasia's morning", "chapter", 41),
            ("Anastasia's ray", "chapter", 44),
            ("Concert in the taiga", "chapter", 51),
            ("Who lights a new star?", "chapter", 57),
            ("Her beloved dachniks", "chapter", 68),
            ("Advice from Anastasia", "chapter", 71),
            ("Sleeping under one's star", "chapter", 82),
            ("A helper and mentor for your child", "chapter", 84),
            ("Forest school", "chapter", 88),
            ("Attentiveness to Man", "chapter", 90),
            ("Flying saucers? Nothing extraordinary!", "chapter", 95),
            ("The brain — a supercomputer", "chapter", 100),
            ('"In him was life; and the life was the light of men"', "chapter", 107),
            ("The need to change one's outlook on the world", "chapter", 110),
            ("A mortal sin", "chapter", 113),
            ("Touching Paradise", "chapter", 117),
            ("Who will bring up our son?", "chapter", 121),
            ("Through a window of time", "chapter", 125),
            ("A strange girl", "chapter", 127),
            ("Bugs", "chapter", 134),
            ("Dreams — creating the future", "chapter", 137),
            ("Across the dark forces' window of time", "chapter", 147),
            ("Strong people", "chapter", 156),
            ("Who are you, Anastasia?", "chapter", 165),
            ("Author's message to readers", "chapter", 168),
            ("Author's message to entrepreneurs", "chapter", 189),
            ("Dreams coming true. Editor's Afterword", "back", 192),
            ("The Ringing Cedars Series at a glance", "back", 199),
            ("Readers' reviews", "back", 202),
        ],
    },
}
