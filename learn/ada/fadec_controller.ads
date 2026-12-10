package Fadec_Controller is
   type Lesson is (Fuel, Feedback, Start, Sensors);
   type Mode is (Off, Starting, Running, Stopping);
   type Inputs is record
      Throttle, Fuel_Demand, Fuel_Applied : Float;
      N1, N2_A, N2_B, EGT : Float;
      Dt, Time_S, Start_S : Float;
      Current_Mode : Mode;
      N2_A_Valid, N2_B_Valid : Boolean;
   end record;
   type Outputs is record
      Fuel : Float;
      Starter, Ignition : Boolean;
   end record;

   procedure Select_Lesson (Item : Lesson);
   function Step (Sample : Inputs) return Outputs;
end Fadec_Controller;
