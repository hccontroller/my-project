"""本地配置与状态持久化"""
import os
import json

DEFAULT_CONFIG = {
    'directory': '',
    'archiveRoot': '',
    'archiveMode': 'move',
    'ownCompany': '赤峰恒邦电子科技有限公司',
    'username': 'admin',
    'password': '',
    'bankMapping': None,
    'sumatraDir': '',
}


class Store:
    def __init__(self, app_dir):
        self.path = os.path.join(app_dir, 'assistant_config.json')
        self.config = dict(DEFAULT_CONFIG)
        self.state = {}
        if os.path.exists(self.path):
            try:
                with open(self.path, encoding='utf-8') as f:
                    data = json.load(f)
                self.config.update(data.get('config', {}))
                self.state.update(data.get('state', {}))
            except Exception:
                pass

    def save(self):
        try:
            with open(self.path, 'w', encoding='utf-8') as f:
                json.dump({'config': self.config, 'state': self.state}, f,
                          ensure_ascii=False, indent=2)
        except Exception:
            pass
