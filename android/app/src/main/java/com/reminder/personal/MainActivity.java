package com.reminder.personal;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Opened by tapping a notification while the app was closed: hand that notification to
        // the app the same way as when it is tapped while the app is running, so it opens the list.
        Intent intent = getIntent();
        if (intent != null && intent.getExtras() != null && intent.getExtras().containsKey("google.message_id")) {
            onNewIntent(intent);
        }
    }
}
