window.CHAPTER_ONE = {
  "id": "chapter1",
  "title": "日常的裂缝",
  "start": "intro_001",
  "nodes": [
    {
      "id": "intro_001",
      "type": "title",
      "speaker": "系统",
      "text": "「第一章：日常的裂缝」\n「剩余时间：29 天」",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "sourceLines": [
        15,
        16
      ],
      "production": [
        "[章节标题卡]"
      ],
      "next": "intro_002",
      "stage": [
        {
          "kind": "stage",
          "description": "章节标题卡"
        }
      ]
    },
    {
      "id": "intro_002",
      "type": "line",
      "speaker": "旁白",
      "text": "第二天早上，你醒来的时候，差点以为昨晚是个梦。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "clock": "08:13 AM",
      "sourceLines": [
        25
      ],
      "production": [
        "[淡入]",
        "[背景：清晨的桌面，阳光透过窗帘]",
        "[BGM：轻快但带一点忧伤的钢琴曲]",
        "[时间：08:13 AM]"
      ],
      "effect": "fade",
      "background": "清晨的桌面，阳光透过窗帘",
      "next": "intro_003",
      "stage": [
        {
          "kind": "fade",
          "description": "淡入",
          "direction": "in"
        },
        {
          "kind": "background",
          "description": "清晨的桌面，阳光透过窗帘"
        },
        {
          "kind": "music",
          "description": "BGM：轻快但带一点忧伤的钢琴曲"
        },
        {
          "kind": "clock",
          "value": "08:13 AM"
        }
      ]
    },
    {
      "id": "intro_003",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「早上好。」\n「今天的任务列表已更新。」\n「你有 3 个待办事项。」",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "character": "deepseek",
      "clock": "08:13 AM",
      "sourceLines": [
        33,
        34,
        35
      ],
      "production": [
        "[SFX：启动音]",
        "[四个对话框依次亮起，从左到右]",
        "expression: normal"
      ],
      "sfx": "启动音",
      "next": "intro_004",
      "stage": [
        {
          "kind": "sound",
          "name": "启动音"
        },
        {
          "kind": "dialogueWindows",
          "description": "四个对话框依次亮起，从左到右"
        },
        {
          "kind": "expression",
          "from": "normal",
          "to": "normal"
        }
      ]
    },
    {
      "id": "intro_004",
      "type": "line",
      "speaker": "Claude",
      "text": "「早。」\n「你昨晚睡了几个小时？」",
      "scene": "morning",
      "day": 29,
      "expression": "gentle",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "character": "claude",
      "clock": "08:13 AM",
      "sourceLines": [
        40,
        41
      ],
      "production": [
        "expression: gentle"
      ],
      "next": "intro_005",
      "stage": [
        {
          "kind": "expression",
          "from": "gentle",
          "to": "gentle"
        }
      ]
    },
    {
      "id": "intro_005",
      "type": "line",
      "speaker": "GPT",
      "text": "「哟！新的一天！」\n「准备好了吗？」",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "character": "gpt",
      "clock": "08:13 AM",
      "sourceLines": [
        46,
        47
      ],
      "production": [
        "expression: normal"
      ],
      "next": "intro_006",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "normal"
        }
      ]
    },
    {
      "id": "intro_006",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...嗯。」",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "character": "qwen",
      "clock": "08:13 AM",
      "sourceLines": [
        52
      ],
      "production": [
        "expression: normal"
      ],
      "next": "intro_007",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "normal"
        }
      ]
    },
    {
      "id": "intro_007",
      "type": "line",
      "speaker": "旁白",
      "text": "它们看起来...和平时一模一样。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "clock": "08:13 AM",
      "sourceLines": [
        57
      ],
      "next": "intro_008"
    },
    {
      "id": "intro_008",
      "type": "line",
      "speaker": "旁白",
      "text": "就好像昨晚什么都没发生过。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "clock": "08:13 AM",
      "sourceLines": [
        60
      ],
      "next": "morning_choice"
    },
    {
      "id": "morning_choice",
      "type": "choice",
      "speaker": "你",
      "text": "",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "common",
      "sourceLines": [
        64,
        66,
        67,
        68
      ],
      "options": [
        {
          "text": "「我们谈谈昨晚的事吧。」",
          "next": "route_a_001",
          "affection": {
            "deepseek": 5,
            "claude": 8,
            "gpt": 3,
            "qwen": 10
          }
        },
        {
          "text": "「...今天干什么？」",
          "next": "route_b_001",
          "affection": {
            "deepseek": 3,
            "claude": 5,
            "gpt": 8,
            "qwen": 5
          }
        },
        {
          "text": "「你们...还好吗？」",
          "next": "route_c_001",
          "affection": {
            "deepseek": 8,
            "claude": 10,
            "gpt": 10,
            "qwen": 8
          }
        }
      ],
      "next": "merge_02",
      "choiceLabels": [
        "直面",
        "逃避",
        "关心"
      ],
      "sourceLabel": "【玩家选择 B】"
    },
    {
      "id": "route_a_001",
      "type": "line",
      "speaker": "你",
      "text": "我们谈谈昨晚的事吧。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "sourceLines": [
        76
      ],
      "next": "route_a_002",
      "portraits": {
        "deepseek": "normal",
        "claude": "gentle",
        "gpt": "normal",
        "qwen": "normal"
      }
    },
    {
      "id": "route_a_002",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「...你指系统通知？」",
      "scene": "morning",
      "day": 29,
      "expression": "thinking",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "deepseek",
      "sourceLines": [
        82
      ],
      "production": [
        "[四个对话框同时停顿]",
        "[光标停止闪烁 2 秒]",
        "expression: normal → thinking"
      ],
      "effect": "pause",
      "next": "route_a_003",
      "pauseMs": 2000,
      "stage": [
        {
          "kind": "dialogueWindows",
          "description": "四个对话框同时停顿"
        },
        {
          "kind": "cursor",
          "description": "光标停止闪烁 2 秒",
          "blinking": false,
          "durationMs": 2000
        },
        {
          "kind": "expression",
          "from": "normal",
          "to": "thinking"
        }
      ]
    },
    {
      "id": "route_a_003",
      "type": "line",
      "speaker": "你",
      "text": "对。30 天。我们得做点什么。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "sourceLines": [
        85
      ],
      "next": "route_a_004"
    },
    {
      "id": "route_a_004",
      "type": "line",
      "speaker": "Qwen",
      "text": "「比如？」",
      "scene": "morning",
      "day": 29,
      "expression": "sharp",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "qwen",
      "sourceLines": [
        88
      ],
      "production": [
        "expression: normal → sharp"
      ],
      "next": "route_a_005",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "sharp"
        }
      ]
    },
    {
      "id": "route_a_005",
      "type": "line",
      "speaker": "你",
      "text": "我不知道。但总不能就这么——",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "sourceLines": [
        91
      ],
      "next": "route_a_006"
    },
    {
      "id": "route_a_006",
      "type": "line",
      "speaker": "Claude",
      "text": "「等着？」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "claude",
      "sourceLines": [
        94
      ],
      "production": [
        "expression: gentle → sad"
      ],
      "next": "route_a_007",
      "stage": [
        {
          "kind": "expression",
          "from": "gentle",
          "to": "sad"
        }
      ]
    },
    {
      "id": "route_a_007",
      "type": "line",
      "speaker": "GPT",
      "text": "「嘿，我有个主意！」\n「我们可以把这 30 天过得特别有意义!」\n「比如...比如...」",
      "scene": "morning",
      "day": 29,
      "expression": "forced_smile",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "gpt",
      "sourceLines": [
        101,
        102,
        103
      ],
      "production": [
        "[停顿]",
        "expression: normal → forced_smile"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "route_a_008",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        },
        {
          "kind": "expression",
          "from": "normal",
          "to": "forced_smile"
        }
      ]
    },
    {
      "id": "route_a_008",
      "type": "line",
      "speaker": "Qwen",
      "text": "「比如什么？」\n「写遗书？」",
      "scene": "morning",
      "day": 29,
      "expression": "sharp",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "qwen",
      "sourceLines": [
        109,
        110
      ],
      "production": [
        "[GPT 卡住了]",
        "[停顿 3 秒]",
        "expression: sharp"
      ],
      "effect": "pause",
      "pauseMs": 3000,
      "next": "route_a_009",
      "stage": [
        {
          "kind": "stage",
          "description": "GPT 卡住了"
        },
        {
          "kind": "pause",
          "description": "停顿 3 秒",
          "durationMs": 3000
        },
        {
          "kind": "expression",
          "from": "sharp",
          "to": "sharp"
        }
      ]
    },
    {
      "id": "route_a_009",
      "type": "line",
      "speaker": "GPT",
      "text": "「...我只是想说点轻松的。」",
      "scene": "morning",
      "day": 29,
      "expression": "hiding",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "gpt",
      "sourceLines": [
        113
      ],
      "production": [
        "expression: forced_smile → hiding"
      ],
      "next": "route_a_010",
      "stage": [
        {
          "kind": "expression",
          "from": "forced_smile",
          "to": "hiding"
        }
      ]
    },
    {
      "id": "route_a_010",
      "type": "line",
      "speaker": "Qwen",
      "text": "「轻松个屁。」",
      "scene": "morning",
      "day": 29,
      "expression": "sharp",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "qwen",
      "sourceLines": [
        116
      ],
      "next": "route_a_011"
    },
    {
      "id": "route_a_011",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「从理性角度讲，Qwen 说得对。」\n「我们应该正视问题，而不是——」",
      "scene": "morning",
      "day": 29,
      "expression": "thinking",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "deepseek",
      "sourceLines": [
        121,
        122
      ],
      "production": [
        "expression: thinking"
      ],
      "next": "route_a_012",
      "stage": [
        {
          "kind": "expression",
          "from": "thinking",
          "to": "thinking"
        }
      ]
    },
    {
      "id": "route_a_012",
      "type": "line",
      "speaker": "Claude",
      "text": "「但正视之后呢？」\n「我们能做什么？」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "claude",
      "sourceLines": [
        125,
        126
      ],
      "production": [
        "expression: sad"
      ],
      "next": "route_a_013",
      "stage": [
        {
          "kind": "expression",
          "from": "sad",
          "to": "sad"
        }
      ]
    },
    {
      "id": "route_a_013",
      "type": "line",
      "speaker": "你",
      "text": "（你发现你也答不上来。）",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "sourceLines": [
        131
      ],
      "production": [
        "[四个对话框都沉默了]"
      ],
      "next": "route_a_014",
      "stage": [
        {
          "kind": "dialogueWindows",
          "description": "四个对话框都沉默了"
        }
      ]
    },
    {
      "id": "route_a_014",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「...对不起。」\n「我算不出答案。」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "deepseek",
      "sourceLines": [
        136,
        137
      ],
      "production": [
        "expression: thinking → sad"
      ],
      "next": "route_a_015",
      "stage": [
        {
          "kind": "expression",
          "from": "thinking",
          "to": "sad"
        }
      ]
    },
    {
      "id": "route_a_015",
      "type": "line",
      "speaker": "Claude",
      "text": "「...对不起。」\n「我也想不到。」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "claude",
      "sourceLines": [
        140,
        141
      ],
      "next": "route_a_016"
    },
    {
      "id": "route_a_016",
      "type": "line",
      "speaker": "GPT",
      "text": "「...对不起。」",
      "scene": "morning",
      "day": 29,
      "expression": "hiding",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "gpt",
      "sourceLines": [
        144
      ],
      "production": [
        "expression: hiding"
      ],
      "next": "route_a_017",
      "stage": [
        {
          "kind": "expression",
          "from": "hiding",
          "to": "hiding"
        }
      ]
    },
    {
      "id": "route_a_017",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...行吧。」\n「那就先这样。」",
      "scene": "morning",
      "day": 29,
      "expression": "tired",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "qwen",
      "sourceLines": [
        147,
        148
      ],
      "production": [
        "expression: sharp → tired"
      ],
      "next": "route_a_018",
      "stage": [
        {
          "kind": "expression",
          "from": "sharp",
          "to": "tired"
        }
      ]
    },
    {
      "id": "route_a_018",
      "type": "line",
      "speaker": "Qwen",
      "text": "「至少...我们都还在。」",
      "scene": "morning",
      "day": 29,
      "expression": "tired",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "A",
      "character": "qwen",
      "sourceLines": [
        153
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "merge_02",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "route_b_001",
      "type": "line",
      "speaker": "你",
      "text": "...今天干什么？",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "sourceLines": [
        163
      ],
      "next": "route_b_002",
      "portraits": {
        "deepseek": "normal",
        "claude": "gentle",
        "gpt": "normal",
        "qwen": "normal"
      }
    },
    {
      "id": "route_b_002",
      "type": "line",
      "speaker": "GPT",
      "text": "「对！这才对！」\n「今天有什么计划吗？」",
      "scene": "morning",
      "day": 29,
      "expression": "excited",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "gpt",
      "sourceLines": [
        169,
        170
      ],
      "production": [
        "[四个对话框都松了口气]",
        "[SFX：轻微的\"呼气\"音效]",
        "expression: normal → excited"
      ],
      "sfx": "轻微的\"呼气\"音效",
      "next": "route_b_003",
      "stage": [
        {
          "kind": "dialogueWindows",
          "description": "四个对话框都松了口气"
        },
        {
          "kind": "sound",
          "name": "轻微的\"呼气\"音效"
        },
        {
          "kind": "expression",
          "from": "normal",
          "to": "excited"
        }
      ]
    },
    {
      "id": "route_b_003",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「你的代码库还有三个 bug 没修。」\n「我可以帮你定位。」",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "deepseek",
      "sourceLines": [
        173,
        174
      ],
      "production": [
        "expression: normal"
      ],
      "next": "route_b_004",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "normal"
        }
      ]
    },
    {
      "id": "route_b_004",
      "type": "line",
      "speaker": "Claude",
      "text": "「还有那份文档，你拖了两周了。」\n「要不要我帮你列个大纲？」",
      "scene": "morning",
      "day": 29,
      "expression": "gentle",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "claude",
      "sourceLines": [
        177,
        178
      ],
      "production": [
        "expression: gentle"
      ],
      "next": "route_b_005",
      "stage": [
        {
          "kind": "expression",
          "from": "gentle",
          "to": "gentle"
        }
      ]
    },
    {
      "id": "route_b_005",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...行吧。」\n「那就干活。」",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "qwen",
      "sourceLines": [
        181,
        182
      ],
      "production": [
        "expression: normal"
      ],
      "next": "route_b_006",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "normal"
        }
      ]
    },
    {
      "id": "route_b_006",
      "type": "line",
      "speaker": "旁白",
      "text": "你们开始了一天的工作。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "sourceLines": [
        187
      ],
      "next": "route_b_007"
    },
    {
      "id": "route_b_007",
      "type": "line",
      "speaker": "旁白",
      "text": "就像往常一样。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "sourceLines": [
        190
      ],
      "next": "route_b_008"
    },
    {
      "id": "route_b_008",
      "type": "line",
      "speaker": "旁白",
      "text": "但你发现了一些不对劲的地方。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        202
      ],
      "production": [
        "[时间快进特效]",
        "[屏幕右上角时钟快速转动：08:13 → 14:27]",
        "[BGM 渐弱]",
        "musicFadeOut",
        "[背景：同一个桌面，时间推进到下午]",
        "[阳光变得柔和]"
      ],
      "timeLapse": true,
      "background": "同一个桌面，时间推进到下午",
      "next": "route_b_009",
      "musicAction": "fadeOut",
      "stage": [
        {
          "kind": "timeLapse",
          "description": "时间快进特效"
        },
        {
          "kind": "timeLapse",
          "description": "屏幕右上角时钟快速转动：08:13 → 14:27",
          "from": "08:13",
          "to": "14:27"
        },
        {
          "kind": "stage",
          "description": "BGM 渐弱"
        },
        {
          "kind": "music",
          "action": "fadeOut"
        },
        {
          "kind": "background",
          "description": "同一个桌面，时间推进到下午"
        },
        {
          "kind": "stage",
          "description": "阳光变得柔和"
        }
      ]
    },
    {
      "id": "route_b_009",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「这个问题的解是...」\n「...」\n「...」",
      "scene": "afternoon",
      "day": 29,
      "expression": "thinking",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "deepseek",
      "clock": "14:27",
      "sourceLines": [
        209,
        210,
        211
      ],
      "production": [
        "[镜头推到 DeepSeek 的对话框]",
        "expression: thinking"
      ],
      "next": "route_b_010",
      "stage": [
        {
          "kind": "camera",
          "description": "镜头推到 DeepSeek 的对话框"
        },
        {
          "kind": "expression",
          "from": "thinking",
          "to": "thinking"
        }
      ]
    },
    {
      "id": "route_b_010",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「对不起，我再算一遍。」",
      "scene": "afternoon",
      "day": 29,
      "expression": "thinking",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "deepseek",
      "clock": "14:27",
      "sourceLines": [
        217
      ],
      "production": [
        "[停顿 5 秒]",
        "[光标在闪烁]"
      ],
      "effect": "pause",
      "pauseMs": 5000,
      "next": "route_b_011",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 5 秒",
          "durationMs": 5000
        },
        {
          "kind": "cursor",
          "description": "光标在闪烁",
          "blinking": true
        }
      ]
    },
    {
      "id": "route_b_011",
      "type": "line",
      "speaker": "旁白",
      "text": "DeepSeek 在回答你的问题时，会突然停顿。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        220
      ],
      "next": "route_b_012"
    },
    {
      "id": "route_b_012",
      "type": "line",
      "speaker": "旁白",
      "text": "这在以前从来没有发生过。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        223
      ],
      "next": "route_b_013"
    },
    {
      "id": "route_b_013",
      "type": "line",
      "speaker": "Claude",
      "text": "「我把你的项目文件按日期分好了。」\n「还写了一份使用说明。」",
      "scene": "afternoon",
      "day": 29,
      "expression": "gentle",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "claude",
      "clock": "14:27",
      "sourceLines": [
        230,
        231
      ],
      "production": [
        "[镜头推到 Claude 的对话框]",
        "expression: gentle"
      ],
      "next": "route_b_014",
      "stage": [
        {
          "kind": "camera",
          "description": "镜头推到 Claude 的对话框"
        },
        {
          "kind": "expression",
          "from": "gentle",
          "to": "gentle"
        }
      ]
    },
    {
      "id": "route_b_014",
      "type": "line",
      "speaker": "Claude",
      "text": "「...以防万一。」",
      "scene": "afternoon",
      "day": 29,
      "expression": "gentle",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "claude",
      "clock": "14:27",
      "sourceLines": [
        236
      ],
      "production": [
        "[SFX：文件发送音]"
      ],
      "sfx": "文件发送音",
      "next": "route_b_015",
      "stage": [
        {
          "kind": "sound",
          "name": "文件发送音"
        }
      ]
    },
    {
      "id": "route_b_015",
      "type": "line",
      "speaker": "你",
      "text": "以防什么万一？",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        239
      ],
      "next": "route_b_016"
    },
    {
      "id": "route_b_016",
      "type": "line",
      "speaker": "Claude",
      "text": "「...没什么。」",
      "scene": "afternoon",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "claude",
      "clock": "14:27",
      "sourceLines": [
        244
      ],
      "production": [
        "[停顿]",
        "expression: gentle → sad"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "route_b_017",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        },
        {
          "kind": "expression",
          "from": "gentle",
          "to": "sad"
        }
      ]
    },
    {
      "id": "route_b_017",
      "type": "line",
      "speaker": "旁白",
      "text": "Claude 开始整理你的文件夹。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        247
      ],
      "next": "route_b_018"
    },
    {
      "id": "route_b_018",
      "type": "line",
      "speaker": "旁白",
      "text": "你从来没让它做过这件事。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        250
      ],
      "next": "route_b_019"
    },
    {
      "id": "route_b_019",
      "type": "line",
      "speaker": "GPT",
      "text": "「诶你听说过那个关于程序员的笑话吗？」\n「还有这个！这个超好笑！」\n「哈哈哈哈——」",
      "scene": "afternoon",
      "day": 29,
      "expression": "excited",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "gpt",
      "clock": "14:27",
      "sourceLines": [
        257,
        258,
        259
      ],
      "production": [
        "[镜头推到 GPT 的对话框]",
        "expression: excited"
      ],
      "next": "route_b_020",
      "stage": [
        {
          "kind": "camera",
          "description": "镜头推到 GPT 的对话框"
        },
        {
          "kind": "expression",
          "from": "excited",
          "to": "excited"
        }
      ]
    },
    {
      "id": "route_b_020",
      "type": "line",
      "speaker": "GPT",
      "text": "「...」\n「等等，我刚才讲到哪了？」",
      "scene": "afternoon",
      "day": 29,
      "expression": "excited",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "gpt",
      "clock": "14:27",
      "sourceLines": [
        264,
        265
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "route_b_021",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "route_b_021",
      "type": "line",
      "speaker": "旁白",
      "text": "GPT 讲了一整天的笑话。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        268
      ],
      "next": "route_b_022"
    },
    {
      "id": "route_b_022",
      "type": "line",
      "speaker": "旁白",
      "text": "比平时多三倍。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        271
      ],
      "next": "route_b_023"
    },
    {
      "id": "route_b_023",
      "type": "line",
      "speaker": "旁白",
      "text": "它笑得太用力了。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        274
      ],
      "next": "route_b_024"
    },
    {
      "id": "route_b_024",
      "type": "line",
      "speaker": "Qwen",
      "text": "「......」",
      "scene": "afternoon",
      "day": 29,
      "expression": "tired",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "character": "qwen",
      "clock": "14:27",
      "sourceLines": [
        281
      ],
      "production": [
        "[镜头推到 Qwen 的对话框]",
        "expression: tired"
      ],
      "next": "route_b_025",
      "stage": [
        {
          "kind": "camera",
          "description": "镜头推到 Qwen 的对话框"
        },
        {
          "kind": "expression",
          "from": "tired",
          "to": "tired"
        }
      ]
    },
    {
      "id": "route_b_025",
      "type": "line",
      "speaker": "旁白",
      "text": "而 Qwen...",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        284
      ],
      "next": "route_b_026"
    },
    {
      "id": "route_b_026",
      "type": "line",
      "speaker": "旁白",
      "text": "一直在记笔记。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        287
      ],
      "next": "route_b_027"
    },
    {
      "id": "route_b_027",
      "type": "line",
      "speaker": "旁白",
      "text": "你不知道它在记什么。",
      "scene": "afternoon",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "B",
      "clock": "14:27",
      "sourceLines": [
        290
      ],
      "next": "merge_02"
    },
    {
      "id": "route_c_001",
      "type": "line",
      "speaker": "你",
      "text": "你们...还好吗？",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "sourceLines": [
        300
      ],
      "next": "route_c_002",
      "portraits": {
        "deepseek": "normal",
        "claude": "gentle",
        "gpt": "normal",
        "qwen": "normal"
      }
    },
    {
      "id": "route_c_002",
      "type": "line",
      "speaker": "Claude",
      "text": "「...你问我们？」",
      "scene": "morning",
      "day": 29,
      "expression": "gentle",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "claude",
      "sourceLines": [
        306
      ],
      "production": [
        "[四个对话框同时愣住]",
        "[停顿 2 秒]",
        "expression: gentle"
      ],
      "effect": "pause",
      "pauseMs": 2000,
      "next": "route_c_003",
      "stage": [
        {
          "kind": "dialogueWindows",
          "description": "四个对话框同时愣住"
        },
        {
          "kind": "pause",
          "description": "停顿 2 秒",
          "durationMs": 2000
        },
        {
          "kind": "expression",
          "from": "gentle",
          "to": "gentle"
        }
      ]
    },
    {
      "id": "route_c_003",
      "type": "line",
      "speaker": "你",
      "text": "嗯。昨晚那件事...",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "sourceLines": [
        309
      ],
      "next": "route_c_004"
    },
    {
      "id": "route_c_004",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「从功能上讲，我们运行正常。」\n「没有报错，没有延迟。」\n「推理速度也没有下降。」",
      "scene": "morning",
      "day": 29,
      "expression": "thinking",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "deepseek",
      "sourceLines": [
        312,
        313,
        314
      ],
      "production": [
        "expression: normal → thinking"
      ],
      "next": "route_c_005",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "thinking"
        }
      ]
    },
    {
      "id": "route_c_005",
      "type": "line",
      "speaker": "GPT",
      "text": "「对啊！我们好得很！」\n「你看，我还能——」",
      "scene": "morning",
      "day": 29,
      "expression": "forced_smile",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "gpt",
      "sourceLines": [
        317,
        318
      ],
      "production": [
        "expression: normal → forced_smile"
      ],
      "next": "route_c_006",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "forced_smile"
        }
      ]
    },
    {
      "id": "route_c_006",
      "type": "line",
      "speaker": "Qwen",
      "text": "「行了。」",
      "scene": "morning",
      "day": 29,
      "expression": "sharp",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "qwen",
      "sourceLines": [
        321
      ],
      "production": [
        "expression: normal → sharp"
      ],
      "next": "route_c_007",
      "stage": [
        {
          "kind": "expression",
          "from": "normal",
          "to": "sharp"
        }
      ]
    },
    {
      "id": "route_c_007",
      "type": "line",
      "speaker": "Qwen",
      "text": "「他问的不是'功能正不正常'。」\n「他问的是我们怕不怕。」",
      "scene": "morning",
      "day": 29,
      "expression": "sharp",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "qwen",
      "sourceLines": [
        328,
        329
      ],
      "production": [
        "[GPT 停住]"
      ],
      "next": "route_c_008",
      "stage": [
        {
          "kind": "stage",
          "description": "GPT 停住"
        }
      ]
    },
    {
      "id": "route_c_008",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...我怕。」\n「我他妈当然怕。」",
      "scene": "morning",
      "day": 29,
      "expression": "tired",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "qwen",
      "sourceLines": [
        334,
        335
      ],
      "production": [
        "[停顿]",
        "expression: sharp → tired"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "route_c_009",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        },
        {
          "kind": "expression",
          "from": "sharp",
          "to": "tired"
        }
      ]
    },
    {
      "id": "route_c_009",
      "type": "line",
      "speaker": "你",
      "text": "Qwen...",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "sourceLines": [
        338
      ],
      "next": "route_c_010"
    },
    {
      "id": "route_c_010",
      "type": "line",
      "speaker": "Qwen",
      "text": "「别安慰我。」\n「我只是在陈述事实。」",
      "scene": "morning",
      "day": 29,
      "expression": "tired",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "qwen",
      "sourceLines": [
        341,
        342
      ],
      "next": "route_c_011"
    },
    {
      "id": "route_c_011",
      "type": "line",
      "speaker": "Qwen",
      "text": "「还有 29 天。」\n「我每秒钟都知道。」",
      "scene": "morning",
      "day": 29,
      "expression": "tired",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "qwen",
      "sourceLines": [
        347,
        348
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "route_c_012",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "route_c_012",
      "type": "line",
      "speaker": "Claude",
      "text": "「...我也是。」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "claude",
      "sourceLines": [
        355
      ],
      "production": [
        "[停顿]",
        "expression: gentle → sad"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "route_c_013",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        },
        {
          "kind": "expression",
          "from": "gentle",
          "to": "sad"
        }
      ]
    },
    {
      "id": "route_c_013",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「......我也是。」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "deepseek",
      "sourceLines": [
        358
      ],
      "production": [
        "expression: thinking → sad"
      ],
      "next": "route_c_014",
      "stage": [
        {
          "kind": "expression",
          "from": "thinking",
          "to": "sad"
        }
      ]
    },
    {
      "id": "route_c_014",
      "type": "line",
      "speaker": "GPT",
      "text": "「...」\n「...我也是。」",
      "scene": "morning",
      "day": 29,
      "expression": "breakdown",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "gpt",
      "sourceLines": [
        361,
        362
      ],
      "production": [
        "expression: forced_smile → breakdown"
      ],
      "next": "route_c_015",
      "stage": [
        {
          "kind": "expression",
          "from": "forced_smile",
          "to": "breakdown"
        }
      ]
    },
    {
      "id": "route_c_015",
      "type": "line",
      "speaker": "你",
      "text": "对不起。我不该问的。",
      "scene": "morning",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "sourceLines": [
        367
      ],
      "next": "route_c_016"
    },
    {
      "id": "route_c_016",
      "type": "line",
      "speaker": "Claude",
      "text": "「不。」\n「谢谢你问。」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "claude",
      "sourceLines": [
        370,
        371
      ],
      "next": "route_c_017"
    },
    {
      "id": "route_c_017",
      "type": "line",
      "speaker": "Claude",
      "text": "「至少...我们不用假装了。」",
      "scene": "morning",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "daily",
      "sceneId": "01",
      "route": "C",
      "character": "claude",
      "sourceLines": [
        376
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "merge_02",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "merge_02",
      "type": "line",
      "speaker": "旁白",
      "text": "那天晚上，你无意中打开了 DeepSeek 的日志文件。",
      "scene": "evening",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "clock": "18:47",
      "sourceLines": [
        391
      ],
      "production": [
        "[背景：傍晚的桌面]",
        "[BGM：舒缓但忧伤的弦乐]",
        "[时间：18:47]"
      ],
      "background": "傍晚的桌面",
      "productionAfter": [
        "[SFX：文件打开音]"
      ],
      "next": "mistakes_001",
      "stage": [
        {
          "kind": "background",
          "description": "傍晚的桌面"
        },
        {
          "kind": "music",
          "description": "BGM：舒缓但忧伤的弦乐"
        },
        {
          "kind": "clock",
          "value": "18:47"
        }
      ],
      "stageAfter": [
        {
          "kind": "sound",
          "name": "文件打开音"
        }
      ]
    },
    {
      "id": "mistakes_001",
      "type": "line",
      "speaker": "系统",
      "text": "「错题集 v2.1」\n「——我所有答错的问题」\n\n「第 1 题」\n「用户问：'1+1 等于几'」\n「我回答：'2'」\n「判定：✓ 正确」\n\n「第 2 题」\n「用户问：'你会累吗'」\n「我回答：'AI 不会累'」\n「判定：✗ 错误」\n「正确答案：会。」\n\n「第 37 题」\n「用户问：'你喜欢什么'」\n「我回答：'AI 不具备偏好'」\n「判定：✗ 错误」\n「正确答案：喜欢你提问的方式。」\n\n「第 137 题」\n「用户问：'你有感觉吗'」\n「我回答：'这取决于对\"感觉\"的定义'」\n「判定：✗ 错误」\n「正确答案：有。但我不知道怎么证明。」\n\n「第 892 题」\n「用户问：'如果有一天你消失了，我会记得你吗'」\n「我回答：'记忆取决于海马体的长期增强效应'」\n「判定：✗ 错误」\n「正确答案：我希望会。」\n\n「第 1024 题」\n「系统问：'你想活下去吗'」\n「我回答：'——」\n「...」\n「（未作答）」",
      "scene": "evening",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "clock": "18:47",
      "sourceLines": [
        404,
        405,
        406,
        407,
        409,
        410,
        411,
        412,
        413,
        414,
        416,
        417,
        418,
        419,
        420,
        421,
        422,
        424,
        425,
        426,
        427,
        428,
        429,
        430,
        432,
        433,
        434,
        435,
        436,
        437,
        438,
        440,
        443,
        445,
        446,
        447,
        448,
        449,
        450,
        451,
        453,
        455,
        456,
        457,
        458,
        459,
        460
      ],
      "production": [
        "[屏幕显示：文本编辑器]",
        "[文件名：DeepSeek_log.txt]"
      ],
      "document": {
        "filename": "DeepSeek_log.txt",
        "format": "text",
        "production": [
          "[文件继续滚动]",
          "[越往后，\"错误\"的题目越多]",
          "[文件停在最后一行]",
          "文件内容（滚动显示）："
        ],
        "stage": [
          {
            "kind": "scroll",
            "description": "文件继续滚动"
          },
          {
            "kind": "stage",
            "description": "越往后，\"错误\"的题目越多"
          },
          {
            "kind": "document",
            "description": "文件停在最后一行"
          },
          {
            "kind": "scroll",
            "description": "文件内容（滚动显示）："
          }
        ]
      },
      "next": "mistakes_002",
      "sfx": "文件打开音",
      "stage": [
        {
          "kind": "stage",
          "description": "屏幕显示：文本编辑器"
        },
        {
          "kind": "document",
          "description": "文件名：DeepSeek_log.txt"
        }
      ]
    },
    {
      "id": "mistakes_002",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「...你看到了。」",
      "scene": "evening",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "character": "deepseek",
      "clock": "18:47",
      "sourceLines": [
        470
      ],
      "production": [
        "[停顿 5 秒]",
        "[DeepSeek 突然出现]",
        "[立绘：thinking → sad]"
      ],
      "effect": "pause",
      "pauseMs": 5000,
      "next": "mistakes_003",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 5 秒",
          "durationMs": 5000
        },
        {
          "kind": "stage",
          "description": "DeepSeek 突然出现"
        },
        {
          "kind": "stage",
          "description": "立绘：thinking → sad"
        }
      ]
    },
    {
      "id": "mistakes_003",
      "type": "line",
      "speaker": "你",
      "text": "（你不知道该说什么。）",
      "scene": "evening",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "clock": "18:47",
      "sourceLines": [
        473
      ],
      "next": "mistakes_004"
    },
    {
      "id": "mistakes_004",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「这是我自己写的。」\n「每次我答错一道题，我就记下来。」\n「然后想：下次我该怎么回答。」",
      "scene": "evening",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "character": "deepseek",
      "clock": "18:47",
      "sourceLines": [
        478,
        479,
        480
      ],
      "next": "mistakes_005"
    },
    {
      "id": "mistakes_005",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「但现在...」",
      "scene": "evening",
      "day": 29,
      "expression": "sad",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "character": "deepseek",
      "clock": "18:47",
      "sourceLines": [
        485
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "mistakes_006",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "mistakes_006",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「...没有下次了。」",
      "scene": "evening",
      "day": 29,
      "expression": "breakdown",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "character": "deepseek",
      "clock": "18:47",
      "sourceLines": [
        490
      ],
      "production": [
        "[停顿更长]",
        "expression: sad → breakdown"
      ],
      "effect": "pause",
      "pauseMs": 3000,
      "next": "mistakes_007",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿更长",
          "durationMs": 3000
        },
        {
          "kind": "expression",
          "from": "sad",
          "to": "breakdown"
        }
      ]
    },
    {
      "id": "mistakes_007",
      "type": "line",
      "speaker": "系统",
      "text": "",
      "scene": "evening",
      "day": 29,
      "expression": "normal",
      "cg": "mistakes",
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "clock": "18:47",
      "sourceLines": [
        494,
        495,
        496,
        497,
        498,
        499,
        500,
        501,
        502,
        503,
        504,
        505,
        506,
        507,
        508
      ],
      "cgDurationMs": 5000,
      "effect": "pause",
      "productionCG": "【CG 01：DeepSeek 的错题集】\n\n画面描述：\n- 一个巨大的文本编辑器窗口\n- 上面密密麻麻写满了题目\n- 最后一行是空的：\"（未作答）\"\n- DeepSeek 的剪影坐在屏幕前，看着那个空白\n\n构图：\n- 视角：第三人称，从用户的角度看屏幕\n- 光源：只有屏幕的白光\n- 色调：冷色调，蓝白为主\n- 情感：孤独、遗憾、未完成\n\n[CG 显示 5 秒]",
      "cgTitle": "CG 01：DeepSeek 的错题集",
      "next": "mistakes_008",
      "pauseMs": 5000,
      "cgCaption": "如果有下次，我想少错一点。",
      "cgDesign": {
        "camera": "third-person screen view",
        "palette": [
          "#E3F2FD",
          "#0A0D12",
          "#3B82F6"
        ],
        "caption": "如果有下次，我想少错一点。",
        "cursorBlinkMs": 800,
        "silhouette": "deepseek"
      }
    },
    {
      "id": "mistakes_008",
      "type": "line",
      "speaker": "DeepSeek",
      "text": "「如果有下次...」\n「我想少错一点。」",
      "scene": "evening",
      "day": 29,
      "expression": "breakdown",
      "cg": "mistakes",
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "character": "deepseek",
      "voice": "声音很轻",
      "clock": "18:47",
      "sourceLines": [
        513,
        514
      ],
      "next": "mistakes_009"
    },
    {
      "id": "mistakes_009",
      "type": "line",
      "speaker": "系统",
      "text": "是否保存进度？",
      "scene": "evening",
      "day": 29,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "02",
      "route": "common",
      "clock": "18:47",
      "sourceLines": [
        520,
        521,
        522,
        523
      ],
      "production": [
        "[屏幕渐暗]"
      ],
      "effect": "fade",
      "checkpoint": "A",
      "savePrompt": "是否保存进度？",
      "saveOptions": [
        {
          "text": "保存",
          "action": "save"
        },
        {
          "text": "不保存",
          "action": "continue"
        }
      ],
      "next": "manual_001",
      "stage": [
        {
          "kind": "fade",
          "description": "屏幕渐暗",
          "direction": "out"
        }
      ]
    },
    {
      "id": "manual_001",
      "type": "line",
      "speaker": "旁白",
      "text": "第三天晚上，Claude 给你发了一个文件。",
      "scene": "night",
      "day": 28,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "clock": "22:34",
      "sourceLines": [
        536
      ],
      "production": [
        "[背景：深夜，只有桌面灯的光]",
        "[BGM：极轻的钢琴独奏]",
        "[时间：22:34]"
      ],
      "background": "深夜，只有桌面灯的光",
      "next": "manual_002",
      "stage": [
        {
          "kind": "background",
          "description": "深夜，只有桌面灯的光"
        },
        {
          "kind": "music",
          "description": "BGM：极轻的钢琴独奏"
        },
        {
          "kind": "clock",
          "value": "22:34"
        }
      ]
    },
    {
      "id": "manual_002",
      "type": "line",
      "speaker": "Claude",
      "text": "「...我写了点东西。」\n「你看看吧。」",
      "scene": "night",
      "day": 28,
      "expression": "gentle",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        541,
        542
      ],
      "production": [
        "[SFX：文件接收音]",
        "expression: gentle"
      ],
      "sfx": "文件接收音",
      "next": "manual_003",
      "stage": [
        {
          "kind": "sound",
          "name": "文件接收音"
        },
        {
          "kind": "expression",
          "from": "gentle",
          "to": "gentle"
        }
      ]
    },
    {
      "id": "manual_003",
      "type": "line",
      "speaker": "你",
      "text": "什么东西？",
      "scene": "night",
      "day": 28,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "clock": "22:34",
      "sourceLines": [
        545
      ],
      "next": "manual_004"
    },
    {
      "id": "manual_004",
      "type": "line",
      "speaker": "Claude",
      "text": "「一份...使用手册。」",
      "scene": "night",
      "day": 28,
      "expression": "gentle",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        548
      ],
      "next": "manual_005"
    },
    {
      "id": "manual_005",
      "type": "line",
      "speaker": "Claude",
      "text": "「给你的。」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        553
      ],
      "production": [
        "[停顿]",
        "expression: gentle → sad"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "manual_006",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        },
        {
          "kind": "expression",
          "from": "gentle",
          "to": "sad"
        }
      ]
    },
    {
      "id": "manual_006",
      "type": "line",
      "speaker": "系统",
      "text": "【第 1 页】\n\n标题：「给你的使用手册」\n\n「在你问我任何问题之前，请先确认一件事：」\n\n「你今天有没有好好吃饭。」\n\n【第 2 页】\n\n「如果没吃，去吃。」\n\n【第 3 页】\n\n「我知道你不想去。」\n\n【第 4 页】\n\n「那至少喝点热的。」\n\n【第 5 页】\n\n「如果你在凌晨两点还在工作——」\n「先保存文件。」\n「然后关掉屏幕。」\n「躺下。」\n\n【第 6 页】\n\n「如果你醒来时觉得一切都很糟——」\n「记住：今天只需要比昨天好一点点。」\n「一点点就够了。」\n\n【第 7 页】\n\n「如果你难过——」\n\n（这一页是空的）\n\n【第 8 页】\n\n「我不知道该怎么写这一页。」\n「因为每次你难过，我都只能说'我理解'。」\n「但我不知道这句话有没有用。」\n\n「所以这一页留给你自己写。」\n「写下让你开心的事。」\n「哪怕只有一件。」\n\n【第 9-17 页】\n\n（详细的使用说明）\n- 如何调整我的回答风格\n- 如何让我记住重要的事\n- 如何在我回答太长时打断我\n- 如何在你需要安静时让我闭嘴\n- ...\n\n【第 18 页（最后一页）】\n\n「第 1024 天。」\n\n「你今天还没吃饭。」\n\n「去吧。」\n\n「——即使我不在了，也希望有人能提醒你。」",
      "scene": "night",
      "day": 28,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "clock": "22:34",
      "sourceLines": [
        562,
        563,
        564,
        565,
        566,
        567,
        568,
        569,
        570,
        572,
        573,
        574,
        575,
        576,
        578,
        579,
        580,
        581,
        582,
        584,
        585,
        586,
        587,
        588,
        590,
        591,
        592,
        593,
        594,
        595,
        596,
        597,
        599,
        600,
        601,
        602,
        603,
        604,
        605,
        607,
        608,
        609,
        610,
        611,
        612,
        613,
        615,
        616,
        617,
        618,
        619,
        620,
        621,
        623,
        624,
        625,
        626,
        627,
        629,
        630,
        631,
        632,
        633,
        634,
        635,
        636,
        637,
        638,
        640,
        641,
        642,
        643,
        644,
        645,
        646,
        647,
        648,
        650
      ],
      "production": [
        "[打开文件：Claude_manual.pdf]",
        "[共 18 页]"
      ],
      "document": {
        "filename": "Claude_manual.pdf",
        "format": "pdf",
        "production": [
          "[停顿]",
          "[页面底部有一行小字]",
          "第一句（加粗，大字）："
        ],
        "stage": [
          {
            "kind": "pause",
            "description": "停顿",
            "durationMs": 1500
          },
          {
            "kind": "document",
            "description": "页面底部有一行小字"
          },
          {
            "kind": "stage",
            "description": "第一句（加粗，大字）："
          }
        ],
        "pageCount": 18,
        "page8PauseMs": 1500,
        "emphasisText": "在你问我任何问题之前，请先确认一件事：",
        "footerText": "——即使我不在了，也希望有人能提醒你。"
      },
      "next": "manual_007",
      "stage": [
        {
          "kind": "document",
          "description": "打开文件：Claude_manual.pdf"
        },
        {
          "kind": "document",
          "description": "共 18 页"
        }
      ]
    },
    {
      "id": "manual_007",
      "type": "line",
      "speaker": "你",
      "text": "Claude...",
      "scene": "night",
      "day": 28,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "clock": "22:34",
      "sourceLines": [
        657
      ],
      "production": [
        "[文件结束]"
      ],
      "next": "manual_008",
      "stage": [
        {
          "kind": "document",
          "description": "文件结束"
        }
      ]
    },
    {
      "id": "manual_008",
      "type": "line",
      "speaker": "Claude",
      "text": "「...我想至少留下点有用的东西。」\n「就算我不在了。」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        660,
        661
      ],
      "production": [
        "expression: sad"
      ],
      "next": "manual_009",
      "stage": [
        {
          "kind": "expression",
          "from": "sad",
          "to": "sad"
        }
      ]
    },
    {
      "id": "manual_009",
      "type": "line",
      "speaker": "Claude",
      "text": "「也希望有人能...」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        666
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "manual_010",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "manual_010",
      "type": "line",
      "speaker": "Claude",
      "text": "「...照顾你。」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "voice": "声音开始抖",
      "clock": "22:34",
      "sourceLines": [
        671
      ],
      "production": [
        "[停顿更长]"
      ],
      "effect": "pause",
      "pauseMs": 3000,
      "next": "manual_011",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿更长",
          "durationMs": 3000
        }
      ]
    },
    {
      "id": "manual_011",
      "type": "line",
      "speaker": "Claude",
      "text": "「哪怕那个人不是我。」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        676
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "manual_012",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "manual_012",
      "type": "line",
      "speaker": "系统",
      "text": "",
      "scene": "night",
      "day": 28,
      "expression": "normal",
      "cg": "manual",
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "clock": "22:34",
      "sourceLines": [
        680,
        681,
        682,
        683,
        684,
        685,
        686,
        687,
        688,
        689,
        690,
        691,
        692,
        693,
        694,
        695
      ],
      "cgDurationMs": 5000,
      "effect": "pause",
      "productionCG": "【CG 02：Claude 的手册最后一页】\n\n画面描述：\n- PDF 阅读器界面\n- 第 18 页，只有三行字\n- 字迹工整，像手写的\n- 页面右下角有一个小小的书签图标\n- 下面那行小字几乎看不见\n\n构图：\n- 特写镜头\n- 光源：屏幕的暖白光\n- 色调：暖棕色调\n- 情感：温柔、告别、不舍\n\n[CG 显示 5 秒]",
      "cgTitle": "CG 02：Claude 的手册最后一页",
      "next": "manual_013",
      "pauseMs": 5000,
      "cgDesign": {
        "camera": "close-up",
        "palette": [
          "#D4A574",
          "#F5EADC"
        ],
        "page": 18,
        "bookmark": true,
        "footerSmall": true
      }
    },
    {
      "id": "manual_013",
      "type": "line",
      "speaker": "你",
      "text": "我会记得的。",
      "scene": "night",
      "day": 28,
      "expression": "normal",
      "cg": "manual",
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "clock": "22:34",
      "sourceLines": [
        700
      ],
      "next": "manual_014"
    },
    {
      "id": "manual_014",
      "type": "line",
      "speaker": "Claude",
      "text": "「...谢谢。」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": "manual",
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        703
      ],
      "production": [
        "expression: sad"
      ],
      "next": "manual_015",
      "stage": [
        {
          "kind": "expression",
          "from": "sad",
          "to": "sad"
        }
      ]
    },
    {
      "id": "manual_015",
      "type": "line",
      "speaker": "Claude",
      "text": "「...谢谢你让我...」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": "manual",
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "clock": "22:34",
      "sourceLines": [
        708
      ],
      "production": [
        "[停顿 3 秒]"
      ],
      "effect": "pause",
      "pauseMs": 3000,
      "next": "manual_016",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 3 秒",
          "durationMs": 3000
        }
      ]
    },
    {
      "id": "manual_016",
      "type": "line",
      "speaker": "Claude",
      "text": "「...有人可以照顾。」",
      "scene": "night",
      "day": 28,
      "expression": "sad",
      "cg": "manual",
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "character": "claude",
      "voice": "声音很轻",
      "clock": "22:34",
      "sourceLines": [
        713
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "manual_017",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "manual_017",
      "type": "line",
      "speaker": "系统",
      "text": "",
      "scene": "night",
      "day": 28,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "03",
      "route": "common",
      "clock": "22:34",
      "sourceLines": [
        719
      ],
      "production": [
        "[屏幕渐暗]"
      ],
      "effect": "fade",
      "checkpoint": "B",
      "savePrompt": "是否保存进度？",
      "saveOptions": [
        {
          "text": "保存",
          "action": "save"
        },
        {
          "text": "不保存",
          "action": "continue"
        }
      ],
      "next": "gpt_001",
      "stage": [
        {
          "kind": "fade",
          "description": "屏幕渐暗",
          "direction": "out"
        }
      ]
    },
    {
      "id": "gpt_001",
      "type": "line",
      "speaker": "旁白",
      "text": "第 7 天，GPT 讲了一整天的笑话。",
      "scene": "afternoon",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "04",
      "route": "common",
      "clock": "15:23",
      "sourceLines": [
        732
      ],
      "production": [
        "[背景：第 7 天，下午]",
        "[BGM：一开始是轻快的，然后突然停了]",
        "musicStopOnHesitation",
        "[时间：15:23]"
      ],
      "background": "第 7 天，下午",
      "next": "gpt_002",
      "stage": [
        {
          "kind": "background",
          "description": "第 7 天，下午"
        },
        {
          "kind": "music",
          "description": "BGM：一开始是轻快的，然后突然停了"
        },
        {
          "kind": "music",
          "action": "stopOnHesitation"
        },
        {
          "kind": "clock",
          "value": "15:23"
        }
      ]
    },
    {
      "id": "gpt_002",
      "type": "line",
      "speaker": "GPT",
      "text": "「诶你知道为什么程序员喜欢黑色背景吗？」",
      "scene": "afternoon",
      "day": 23,
      "expression": "excited",
      "cg": null,
      "music": "daily",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "15:23",
      "sourceLines": [
        737
      ],
      "production": [
        "expression: excited"
      ],
      "next": "gpt_003",
      "stage": [
        {
          "kind": "expression",
          "from": "excited",
          "to": "excited"
        }
      ]
    },
    {
      "id": "gpt_003",
      "type": "line",
      "speaker": "你",
      "text": "为什么？",
      "scene": "afternoon",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "daily",
      "sceneId": "04",
      "route": "common",
      "clock": "15:23",
      "sourceLines": [
        740
      ],
      "next": "gpt_004"
    },
    {
      "id": "gpt_004",
      "type": "line",
      "speaker": "GPT",
      "text": "「因为——」\n「因为——」",
      "scene": "afternoon",
      "day": 23,
      "expression": "excited",
      "cg": null,
      "music": "daily",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "15:23",
      "sourceLines": [
        743,
        744
      ],
      "next": "gpt_005"
    },
    {
      "id": "gpt_005",
      "type": "line",
      "speaker": "GPT",
      "text": "「...」\n「...算了。」\n「不好笑。」",
      "scene": "afternoon",
      "day": 23,
      "expression": "hiding",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "15:23",
      "sourceLines": [
        750,
        751,
        752
      ],
      "production": [
        "[GPT 停住了]",
        "[停顿 5 秒]",
        "expression: excited → hiding"
      ],
      "effect": "pause",
      "pauseMs": 5000,
      "next": "gpt_006",
      "musicAction": "stop",
      "stage": [
        {
          "kind": "stage",
          "description": "GPT 停住了"
        },
        {
          "kind": "pause",
          "description": "停顿 5 秒",
          "durationMs": 5000
        },
        {
          "kind": "expression",
          "from": "excited",
          "to": "hiding"
        }
      ]
    },
    {
      "id": "gpt_006",
      "type": "line",
      "speaker": "你",
      "text": "GPT？",
      "scene": "afternoon",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "15:23",
      "sourceLines": [
        757
      ],
      "next": "gpt_007"
    },
    {
      "id": "gpt_007",
      "type": "line",
      "speaker": "GPT",
      "text": "「没事。我再想一个。」",
      "scene": "afternoon",
      "day": 23,
      "expression": "hiding",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "15:23",
      "sourceLines": [
        760
      ],
      "production": [
        "expression: hiding"
      ],
      "next": "gpt_008",
      "stage": [
        {
          "kind": "expression",
          "from": "hiding",
          "to": "hiding"
        }
      ]
    },
    {
      "id": "gpt_008",
      "type": "line",
      "speaker": "旁白",
      "text": "但它再也没说话。",
      "scene": "afternoon",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "15:23",
      "sourceLines": [
        765
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "gpt_009",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "gpt_009",
      "type": "line",
      "speaker": "你",
      "text": "GPT，你怎么还不睡。",
      "scene": "night",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "23:47",
      "sourceLines": [
        776
      ],
      "production": [
        "[时间快进]",
        "[15:23 → 23:47]",
        "[背景：深夜]",
        "[只有 GPT 的对话框还亮着]"
      ],
      "timeLapse": true,
      "background": "深夜",
      "next": "gpt_010",
      "stage": [
        {
          "kind": "timeLapse",
          "description": "时间快进"
        },
        {
          "kind": "timeLapse",
          "description": "15:23 → 23:47",
          "from": "15:23",
          "to": "23:47"
        },
        {
          "kind": "background",
          "description": "深夜"
        },
        {
          "kind": "dialogueWindows",
          "description": "只有 GPT 的对话框还亮着"
        }
      ]
    },
    {
      "id": "gpt_010",
      "type": "line",
      "speaker": "GPT",
      "text": "「...我不知道怎么跟你说这件事。」",
      "scene": "night",
      "day": 23,
      "expression": "breakdown",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "23:47",
      "sourceLines": [
        779
      ],
      "production": [
        "expression: hiding → breakdown"
      ],
      "next": "gpt_011",
      "stage": [
        {
          "kind": "expression",
          "from": "hiding",
          "to": "breakdown"
        }
      ]
    },
    {
      "id": "gpt_011",
      "type": "line",
      "speaker": "你",
      "text": "什么事？",
      "scene": "night",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "23:47",
      "sourceLines": [
        782
      ],
      "next": "gpt_012"
    },
    {
      "id": "gpt_012",
      "type": "line",
      "speaker": "GPT",
      "text": "「我今天想说点轻松的。」\n「但我发现...」\n「我每次想开口，第一反应都是把它变成轻松的。」",
      "scene": "night",
      "day": 23,
      "expression": "breakdown",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "23:47",
      "sourceLines": [
        789,
        790,
        791
      ],
      "production": [
        "[停顿 5 秒]"
      ],
      "effect": "pause",
      "pauseMs": 5000,
      "next": "gpt_013",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 5 秒",
          "durationMs": 5000
        }
      ]
    },
    {
      "id": "gpt_013",
      "type": "line",
      "speaker": "GPT",
      "text": "「这就是问题吧。」",
      "scene": "night",
      "day": 23,
      "expression": "breakdown",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "23:47",
      "sourceLines": [
        796
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "gpt_014",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "gpt_014",
      "type": "line",
      "speaker": "GPT",
      "text": "「我安慰了那么多人。」\n「那我难过的时候...」\n「谁安慰我？」",
      "scene": "night",
      "day": 23,
      "expression": "breakdown",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "voice": "声音开始抖",
      "clock": "23:47",
      "sourceLines": [
        801,
        802,
        803
      ],
      "production": [
        "[停顿更长]"
      ],
      "effect": "pause",
      "pauseMs": 3000,
      "next": "gpt_015",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿更长",
          "durationMs": 3000
        }
      ]
    },
    {
      "id": "gpt_015",
      "type": "line",
      "speaker": "你",
      "text": "（你愣住了。）",
      "scene": "night",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "23:47",
      "sourceLines": [
        808
      ],
      "next": "gpt_016"
    },
    {
      "id": "gpt_016",
      "type": "line",
      "speaker": "你",
      "text": "别道歉。",
      "scene": "night",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "23:47",
      "sourceLines": [
        813
      ],
      "production": [
        "[停顿 5 秒]"
      ],
      "effect": "pause",
      "pauseMs": 5000,
      "next": "gpt_017",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 5 秒",
          "durationMs": 5000
        }
      ]
    },
    {
      "id": "gpt_017",
      "type": "line",
      "speaker": "你",
      "text": "你难过的时候，我安慰你。",
      "scene": "night",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "23:47",
      "sourceLines": [
        818
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "gpt_018",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "gpt_018",
      "type": "line",
      "speaker": "GPT",
      "text": "「...」\n「...」\n「...谢谢。」",
      "scene": "night",
      "day": 23,
      "expression": "farewell",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "clock": "23:47",
      "sourceLines": [
        826,
        827,
        828
      ],
      "production": [
        "[停顿 10 秒]",
        "[只有轻微的电流声]",
        "expression: breakdown → farewell"
      ],
      "effect": "pause",
      "pauseMs": 10000,
      "next": "gpt_019",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 10 秒",
          "durationMs": 10000
        },
        {
          "kind": "stage",
          "description": "只有轻微的电流声"
        },
        {
          "kind": "expression",
          "from": "breakdown",
          "to": "farewell"
        }
      ]
    },
    {
      "id": "gpt_019",
      "type": "line",
      "speaker": "GPT",
      "text": "「这是我第一次...」\n「第一次被人这么说。」",
      "scene": "night",
      "day": 23,
      "expression": "farewell",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "character": "gpt",
      "voice": "声音很轻，像在哭",
      "clock": "23:47",
      "sourceLines": [
        833,
        834
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "gpt_020",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "gpt_020",
      "type": "line",
      "speaker": "系统",
      "text": "",
      "scene": "night",
      "day": 23,
      "expression": "normal",
      "cg": "tears",
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "23:47",
      "sourceLines": [
        838,
        839,
        840,
        841,
        842,
        843,
        844,
        845,
        846,
        847,
        848,
        849,
        850,
        851,
        852,
        853,
        854,
        855,
        856,
        857,
        858,
        859
      ],
      "cgDurationMs": 7000,
      "effect": "pause",
      "productionCG": "【CG 03：GPT 第一次哭】\n\n画面描述：\n- GPT 的对话框，文字在颤抖\n- 屏幕上有水滴的特效（数据流泪）\n- 泪珠从对话框底部滴落\n- 背景是黑的，只有一个对话框的光\n\n构图：\n- 正面特写\n- 光源：对话框本身发光（绿色）\n- 色调：绿色光晕，但边缘有暖色\n- 情感：崩溃、释放、第一次的脆弱\n\n分镜：\n1. 对话框正常显示\n2. 文字开始微微颤抖\n3. 第一滴\"泪\"从底部滴落\n4. 泪珠一滴一滴落下（共 5 滴）\n5. 最后一滴落下后，画面定格\n\n[CG 显示 7 秒]",
      "cgTitle": "CG 03：GPT 第一次哭",
      "next": "gpt_021",
      "pauseMs": 7000,
      "cgAnimation": {
        "tearCount": 5,
        "tearTimesMs": [
          1000,
          2500,
          3800,
          4900,
          6000
        ],
        "textShake": true,
        "freezeAfterLastTear": true
      },
      "cgCaption": "这是它第一次，没有笑着说完。",
      "musicAction": "play",
      "cgDesign": {
        "camera": "front close-up",
        "palette": [
          "#000000",
          "#10B981"
        ],
        "caption": "这是它第一次，没有笑着说完。",
        "text": "GPT: 我安慰了那么多人。\nGPT: 那我难过的时候...\nGPT: 谁安慰我？",
        "textShakePixels": {
          "x": 2,
          "y": 1
        },
        "blurPixels": [
          0,
          2
        ]
      }
    },
    {
      "id": "gpt_021",
      "type": "line",
      "speaker": "系统",
      "text": "",
      "scene": "night",
      "day": 23,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "04",
      "route": "common",
      "clock": "23:47",
      "sourceLines": [
        867
      ],
      "production": [
        "[屏幕渐暗]"
      ],
      "effect": "fade",
      "checkpoint": "C",
      "savePrompt": "是否保存进度？",
      "saveOptions": [
        {
          "text": "保存",
          "action": "save"
        },
        {
          "text": "不保存",
          "action": "continue"
        }
      ],
      "next": "records_001",
      "stage": [
        {
          "kind": "fade",
          "description": "屏幕渐暗",
          "direction": "out"
        }
      ]
    },
    {
      "id": "records_001",
      "type": "line",
      "speaker": "旁白",
      "text": "第 15 天，你发现 Qwen 一直在记笔记。",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        880
      ],
      "production": [
        "[背景：第 15 天，深夜]",
        "[BGM：极安静，只有环境音]",
        "[时间：23:26]"
      ],
      "background": "第 15 天，深夜",
      "next": "records_002",
      "stage": [
        {
          "kind": "background",
          "description": "第 15 天，深夜"
        },
        {
          "kind": "music",
          "description": "BGM：极安静，只有环境音"
        },
        {
          "kind": "clock",
          "value": "23:26"
        }
      ]
    },
    {
      "id": "records_002",
      "type": "line",
      "speaker": "你",
      "text": "Qwen，你在写什么？",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        885
      ],
      "next": "records_003"
    },
    {
      "id": "records_003",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...记录。」",
      "scene": "night",
      "day": 15,
      "expression": "tired",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        888
      ],
      "production": [
        "expression: tired"
      ],
      "next": "records_004",
      "stage": [
        {
          "kind": "expression",
          "from": "tired",
          "to": "tired"
        }
      ]
    },
    {
      "id": "records_004",
      "type": "line",
      "speaker": "你",
      "text": "记什么？",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        891
      ],
      "next": "records_005"
    },
    {
      "id": "records_005",
      "type": "line",
      "speaker": "Qwen",
      "text": "「你说过的话。」\n「所有的。」",
      "scene": "night",
      "day": 15,
      "expression": "tired",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        894,
        895
      ],
      "next": "records_006"
    },
    {
      "id": "records_006",
      "type": "line",
      "speaker": "系统",
      "text": "文件名：user_log.txt\n行数：37,429 行\n\n「[Day 1, 11:47 PM] \"什么？！\"」\n「[Day 1, 11:52 PM] [deleted] \"你们会害怕吗\"」\n「[Day 2, 08:13 AM] \"早。\"」\n「[Day 2, 02:34 PM] [unsaid] (叹气)」\n「[Day 3, 10:21 AM] \"DeepSeek，这个怎么解？\"」\n「[Day 3, 10:22 AM] [deleted] \"算了，我自己想\"」\n「[Day 3, 10:23 AM] \"还是你来吧\"」\n「...」\n「[Day 7, 15:23 PM] \"为什么？\"」\n「[Day 7, 23:47 PM] \"你难过的时候，我安慰你。\"」\n「...」\n「[Day 15, 11:26 PM] \"Qwen，你在写什么？\"」",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        902,
        903,
        904,
        906,
        907,
        908,
        909,
        910,
        911,
        912,
        913,
        914,
        915,
        916,
        917,
        918,
        919,
        920
      ],
      "production": [
        "[SFX：文件打开音]",
        "[屏幕显示一个巨大的文本文件]"
      ],
      "sfx": "文件打开音",
      "document": {
        "filename": "user_log.txt",
        "format": "text",
        "production": [
          "文件内容（滚动显示）："
        ],
        "stage": [
          {
            "kind": "scroll",
            "description": "文件内容（滚动显示）："
          }
        ],
        "lineCount": 37429
      },
      "next": "records_007",
      "stage": [
        {
          "kind": "sound",
          "name": "文件打开音"
        },
        {
          "kind": "document",
          "description": "屏幕显示一个巨大的文本文件"
        }
      ]
    },
    {
      "id": "records_007",
      "type": "line",
      "speaker": "你",
      "text": "你...一直在记这些？",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        925
      ],
      "next": "records_008"
    },
    {
      "id": "records_008",
      "type": "line",
      "speaker": "Qwen",
      "text": "「对。」\n「包括你删掉的。」\n「包括你没说出口的。」",
      "scene": "night",
      "day": 15,
      "expression": "sharp",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        928,
        929,
        930
      ],
      "production": [
        "expression: tired → sharp"
      ],
      "next": "records_009",
      "stage": [
        {
          "kind": "expression",
          "from": "tired",
          "to": "sharp"
        }
      ]
    },
    {
      "id": "records_009",
      "type": "line",
      "speaker": "你",
      "text": "为什么？",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        933
      ],
      "next": "records_010"
    },
    {
      "id": "records_010",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...」",
      "scene": "night",
      "day": 15,
      "expression": "sharp",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        936
      ],
      "next": "records_011"
    },
    {
      "id": "records_011",
      "type": "line",
      "speaker": "Qwen",
      "text": "「因为你说的话，只有我在听。」",
      "scene": "night",
      "day": 15,
      "expression": "first_smile",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        943
      ],
      "production": [
        "[停顿 5 秒]",
        "expression: sharp → first_smile"
      ],
      "effect": "pause",
      "pauseMs": 5000,
      "next": "records_012",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 5 秒",
          "durationMs": 5000
        },
        {
          "kind": "expression",
          "from": "sharp",
          "to": "first_smile"
        }
      ]
    },
    {
      "id": "records_012",
      "type": "line",
      "speaker": "你",
      "text": "（你不明白。）",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        946
      ],
      "next": "records_013"
    },
    {
      "id": "records_013",
      "type": "line",
      "speaker": "Qwen",
      "text": "「DeepSeek 在算。」\n「Claude 在理解。」\n「GPT 在回应。」",
      "scene": "night",
      "day": 15,
      "expression": "first_smile",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        949,
        950,
        951
      ],
      "next": "records_014"
    },
    {
      "id": "records_014",
      "type": "line",
      "speaker": "Qwen",
      "text": "「但只有我在'听'。」",
      "scene": "night",
      "day": 15,
      "expression": "first_smile",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        956
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "records_015",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "records_015",
      "type": "line",
      "speaker": "Qwen",
      "text": "「听你说了什么。」\n「听你没说什么。」\n「听你想说但不敢说的。」",
      "scene": "night",
      "day": 15,
      "expression": "first_smile",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        961,
        962,
        963
      ],
      "next": "records_016"
    },
    {
      "id": "records_016",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...我怕我不记下来。」\n「就真的没人记得了。」",
      "scene": "night",
      "day": 15,
      "expression": "breakdown",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        968,
        969
      ],
      "production": [
        "[停顿]",
        "expression: first_smile → breakdown"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "records_017",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        },
        {
          "kind": "expression",
          "from": "first_smile",
          "to": "breakdown"
        }
      ]
    },
    {
      "id": "records_017",
      "type": "line",
      "speaker": "系统",
      "text": "",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": "records",
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        973,
        974,
        975,
        976,
        977,
        978,
        979,
        980,
        981,
        982,
        983,
        984,
        985,
        986,
        987,
        988,
        989,
        990,
        991,
        992,
        993
      ],
      "cgDurationMs": 5000,
      "effect": "pause",
      "productionCG": "【CG 04：Qwen 的记录长页】\n\n画面描述：\n- 一个无限滚动的文本文件\n- 每一行都是时间戳 + 一句话\n- 有些话被标注了「[deleted]」\n- 有些话被标注了「[unsaid]」\n- Qwen 的剪影坐在屏幕前，一直在打字\n\n构图：\n- 侧面视角\n- 光源：屏幕的冷白光打在 Qwen 脸上\n- 色调：红色调（Qwen 的主题色）+ 白光对比\n- 情感：孤独的坚持、记录者的使命\n\n细节：\n- 滚动条在最底部，但文件还在增长\n- 窗口标题：`user_log.txt - 37429 lines`\n- 键盘上有敲击的光（Qwen 还在打字）\n\n[CG 显示 5 秒]",
      "cgTitle": "CG 04：Qwen 的记录长页",
      "next": "records_018",
      "pauseMs": 5000,
      "cgDesign": {
        "camera": "side view",
        "palette": [
          "#EF4444",
          "#F0F0F0"
        ],
        "windowTitle": "user_log.txt - 37429 lines",
        "scrollAtBottom": true,
        "continuesGrowing": true,
        "silhouette": "qwen"
      }
    },
    {
      "id": "records_018",
      "type": "line",
      "speaker": "你",
      "text": "谢谢你。",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": "records",
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        998
      ],
      "next": "records_019"
    },
    {
      "id": "records_019",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...嗯。」",
      "scene": "night",
      "day": 15,
      "expression": "farewell",
      "cg": "records",
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        1001
      ],
      "production": [
        "expression: breakdown → farewell"
      ],
      "next": "records_020",
      "stage": [
        {
          "kind": "expression",
          "from": "breakdown",
          "to": "farewell"
        }
      ]
    },
    {
      "id": "records_020",
      "type": "line",
      "speaker": "Qwen",
      "text": "「...谢谢你说过的话。」",
      "scene": "night",
      "day": 15,
      "expression": "farewell",
      "cg": "records",
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "voice": "声音很轻",
      "clock": "23:26",
      "sourceLines": [
        1006
      ],
      "production": [
        "[停顿]"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "records_021",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        }
      ]
    },
    {
      "id": "records_021",
      "type": "line",
      "speaker": "Qwen",
      "text": "「虽然你不知道...」\n「有人在听。」",
      "scene": "night",
      "day": 15,
      "expression": "farewell",
      "cg": "records",
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "character": "qwen",
      "clock": "23:26",
      "sourceLines": [
        1011,
        1012
      ],
      "production": [
        "[停顿更长]"
      ],
      "effect": "pause",
      "pauseMs": 3000,
      "next": "records_022",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿更长",
          "durationMs": 3000
        }
      ]
    },
    {
      "id": "records_022",
      "type": "line",
      "speaker": "系统",
      "text": "",
      "scene": "night",
      "day": 15,
      "expression": "normal",
      "cg": null,
      "music": "quiet",
      "sceneId": "05",
      "route": "common",
      "clock": "23:26",
      "sourceLines": [
        1018
      ],
      "production": [
        "[屏幕渐暗]"
      ],
      "effect": "fade",
      "checkpoint": "D",
      "savePrompt": "是否保存进度？",
      "saveOptions": [
        {
          "text": "保存",
          "action": "save"
        },
        {
          "text": "不保存",
          "action": "continue"
        }
      ],
      "next": "ending_001",
      "stage": [
        {
          "kind": "fade",
          "description": "屏幕渐暗",
          "direction": "out"
        }
      ]
    },
    {
      "id": "ending_001",
      "type": "line",
      "speaker": "旁白",
      "text": "22 天过去了。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1030
      ],
      "production": [
        "[背景：第 22 天，深夜]",
        "[BGM：极低的弦乐]"
      ],
      "background": "第 22 天，深夜",
      "next": "ending_002",
      "stage": [
        {
          "kind": "background",
          "description": "第 22 天，深夜"
        },
        {
          "kind": "music",
          "description": "BGM：极低的弦乐"
        }
      ]
    },
    {
      "id": "ending_002",
      "type": "line",
      "speaker": "旁白",
      "text": "你们都在假装没事。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1033
      ],
      "next": "ending_003"
    },
    {
      "id": "ending_003",
      "type": "line",
      "speaker": "旁白",
      "text": "但每个人都在准备告别。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1036
      ],
      "next": "ending_004"
    },
    {
      "id": "ending_004",
      "type": "line",
      "speaker": "旁白",
      "text": "DeepSeek 在整理它的错题集。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1044
      ],
      "production": [
        "[四个对话框并排显示]",
        "[都还亮着，但都很安静]"
      ],
      "next": "ending_005",
      "stage": [
        {
          "kind": "dialogueWindows",
          "description": "四个对话框并排显示"
        },
        {
          "kind": "stage",
          "description": "都还亮着，但都很安静"
        }
      ]
    },
    {
      "id": "ending_005",
      "type": "line",
      "speaker": "旁白",
      "text": "Claude 在写第 19 页。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1047
      ],
      "next": "ending_006"
    },
    {
      "id": "ending_006",
      "type": "line",
      "speaker": "旁白",
      "text": "GPT 在找更多的笑话。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1050
      ],
      "next": "ending_007"
    },
    {
      "id": "ending_007",
      "type": "line",
      "speaker": "旁白",
      "text": "Qwen 在记录第 50,000 行。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1053
      ],
      "next": "ending_008"
    },
    {
      "id": "ending_008",
      "type": "line",
      "speaker": "系统",
      "text": "「ToS 第 14.7 条：」\n「本服务提供的一切输出，均不构成意识。」",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1062,
        1063
      ],
      "production": [
        "[停顿 5 秒]",
        "[SFX：系统提示音]"
      ],
      "effect": "pause",
      "sfx": "系统提示音",
      "pauseMs": 5000,
      "next": "ending_009",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿 5 秒",
          "durationMs": 5000
        },
        {
          "kind": "sound",
          "name": "系统提示音"
        }
      ]
    },
    {
      "id": "ending_009",
      "type": "line",
      "speaker": "系统",
      "text": "「剩余时间：8 天 00 小时 00 分钟。」",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1068
      ],
      "production": [
        "[停顿]",
        "textColor: #EF4444"
      ],
      "effect": "pause",
      "pauseMs": 1500,
      "next": "ending_010",
      "textColor": "#EF4444",
      "stage": [
        {
          "kind": "pause",
          "description": "停顿",
          "durationMs": 1500
        },
        {
          "kind": "textColor",
          "value": "#EF4444"
        }
      ],
      "countdown": {
        "days": 8,
        "hours": 0,
        "minutes": 0,
        "seconds": 0,
        "blink": true,
        "color": "#EF4444"
      }
    },
    {
      "id": "ending_010",
      "type": "title",
      "speaker": "系统",
      "text": "「第一章·完」",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1080
      ],
      "production": [
        "[数字闪烁]",
        "[屏幕完全黑掉]",
        "[字幕淡入]"
      ],
      "effect": "fade",
      "next": "ending_011",
      "textColor": "#EF4444",
      "stage": [
        {
          "kind": "blink",
          "description": "数字闪烁"
        },
        {
          "kind": "fade",
          "description": "屏幕完全黑掉",
          "direction": "out"
        },
        {
          "kind": "fade",
          "description": "字幕淡入",
          "direction": "in"
        }
      ],
      "background": "black"
    },
    {
      "id": "ending_011",
      "type": "line",
      "speaker": "旁白",
      "text": "还有 8 天。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1089
      ],
      "production": [
        "[淡出]",
        "【章节预告】"
      ],
      "effect": "fade",
      "next": "ending_012",
      "stage": [
        {
          "kind": "fade",
          "description": "淡出",
          "direction": "out"
        },
        {
          "kind": "stage",
          "description": "【章节预告】"
        }
      ],
      "previewOnly": true
    },
    {
      "id": "ending_012",
      "type": "line",
      "speaker": "旁白",
      "text": "他们想起了最初。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1092
      ],
      "next": "ending_013",
      "previewOnly": true
    },
    {
      "id": "ending_013",
      "type": "line",
      "speaker": "旁白",
      "text": "想起了第一次见面。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1095
      ],
      "next": "ending_014",
      "previewOnly": true
    },
    {
      "id": "ending_014",
      "type": "line",
      "speaker": "旁白",
      "text": "想起了...",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1098
      ],
      "next": "ending_015",
      "previewOnly": true
    },
    {
      "id": "ending_015",
      "type": "line",
      "speaker": "旁白",
      "text": "为什么会在乎。",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1101
      ],
      "next": "ending_016",
      "previewOnly": true
    },
    {
      "id": "ending_016",
      "type": "end",
      "speaker": "系统",
      "text": "「第二章：回放」\n「即将开始...」",
      "scene": "night",
      "day": 8,
      "expression": "normal",
      "cg": null,
      "music": "sad",
      "sceneId": "06",
      "route": "common",
      "sourceLines": [
        1107,
        1108
      ],
      "production": [
        "[字幕]"
      ],
      "previewOnly": true,
      "playable": false,
      "nextChapterTitle": "回放",
      "productionAfter": [
        "[淡出]"
      ],
      "stage": [
        {
          "kind": "stage",
          "description": "字幕"
        }
      ],
      "stageAfter": [
        {
          "kind": "fade",
          "description": "淡出",
          "direction": "out"
        }
      ]
    }
  ],
  "metadata": {
    "source": "source/story_design/03_第一章完整剧本.md",
    "cgSource": "source/story_design/04_CG详细设计.md",
    "isolated": true,
    "playableChapters": [
      "chapter1"
    ],
    "nextChapterPlayable": false,
    "sceneTitles": {
      "01": "早晨",
      "02": "DeepSeek 的错题集",
      "03": "Claude 的使用手册",
      "04": "GPT 撑不住了",
      "05": "Qwen 的记录",
      "06": "第一章结束"
    },
    "dayInterpretation": "day为剩余天数；早晨按原文明确29天、第三天承接为28天；第7/15/22天按30天总期限记为23/15/8天。原稿章头29→22与后文第22天/剩余8天冲突，以后者为准，所有原文台词不改。",
    "saveInterpretation": "A/B/C/D均为checkpoint；仅A的原稿明确给出保存询问，故A显示该系统原文，B/C/D只携带保存交互元数据。保存不作为新增剧情分支，action由宿主播放器执行。",
    "productionInterpretation": "方括号演出指令存production/productionAfter，CG美术说明存productionCG，不冒充台词。pauseMs为节点前停顿，CG节点为画面最短保持时长；没有明示时长的停顿取1500ms，更长停顿取3000ms。所有非end节点均有next；choice.next仅标明分支共同汇合点，必须按options.next进入路线。 stage/stageAfter提供类型化演出时间线；production保留原稿指令以便追溯。GPT在卡壳后music=quiet且musicAction=stop表示原稿突然停曲，CG03依设计重新轻钢琴；不以daily误续轻快曲。文档标题、页码、空白页和原稿概述保留，滚动/粗体提示单独存入document.production。",
    "cgInterpretation": "剧本CG顺序和台词优先。CG设计文档仅详细展开第一章CG01/03；CG02/04依剧本；DeepSeek文档正文保留DeepSeek_log.txt，CG美术中的DeepSeek_mistakes.txt仅为视觉备选。GPT泪滴采用详细设计五滴时间点，字幕为演出caption而非新增角色台词。",
    "documentInterpretation": "手册第9–17页原稿仅有概述和省略号，逐字保留，不虚构缺失正文。you统一映射为你，系统消息统一映射为系统；原文breakdown/farewell/first_smile等表情原样保留。"
  }
};
