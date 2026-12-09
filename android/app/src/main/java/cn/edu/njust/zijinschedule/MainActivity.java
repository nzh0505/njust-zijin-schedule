package cn.edu.njust.zijinschedule;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NjustSyncPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
